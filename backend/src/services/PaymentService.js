const crypto = require('crypto');
const { getRazorpayInstance } = require('../config/razorpay');
const supabase = require('../config/supabase');

class PaymentService {
  /**
   * Create a new Razorpay Order for Topups or non-recurring purchases.
   */
  async createTopupOrder(profileId, amountINR) {
    const rzp = getRazorpayInstance();
    if (!rzp) throw new Error('Razorpay is not configured.');

    const amountPaise = Math.round(amountINR * 100);

    const options = {
      amount: amountPaise,
      currency: 'INR',
      receipt: `receipt_topup_${profileId.slice(0, 8)}_${Date.now()}`,
      notes: { profileId, type: 'TOPUP' }
    };

    try {
      const order = await rzp.orders.create(options);
      
      // Persist to pending transactions
      const { data, error } = await supabase.from('payment_transactions').insert({
        profile_id: profileId,
        razorpay_order_id: order.id,
        amount_inr_paise: amountPaise,
        currency: 'INR',
        type: 'TOPUP',
        status: 'CREATED'
      }).select().single();

      if (error) throw error;
      return { orderId: order.id, amount: order.amount, currency: order.currency };
    } catch (err) {
      console.error('Failed to create Razorpay order:', err);
      throw new Error('Payment initialization failed.');
    }
  }

  /**
   * Create a new Razorpay Order for Subscription upgrades.
   */
  async createSubscriptionOrder(profileId, tier) {
    const rzp = getRazorpayInstance();
    if (!rzp) throw new Error('Razorpay is not configured.');

    let amountINR = 0;
    if (tier === 'SCALE') amountINR = 2499;
    else if (tier === 'GROWTH') amountINR = 7999;
    else throw new Error('Invalid plan tier.');

    const amountPaise = amountINR * 100;

    const options = {
      amount: amountPaise,
      currency: 'INR',
      receipt: `receipt_sub_${profileId.slice(0, 8)}_${Date.now()}`,
      notes: { profileId, tier, type: 'SUBSCRIPTION_CREATION' }
    };

    try {
      const order = await rzp.orders.create(options);
      
      // Persist to pending transactions
      const { data, error } = await supabase.from('payment_transactions').insert({
        profile_id: profileId,
        razorpay_order_id: order.id,
        amount_inr_paise: amountPaise,
        currency: 'INR',
        type: 'SUBSCRIPTION_CREATION',
        status: 'CREATED'
      }).select().single();

      if (error) throw error;
      return { orderId: order.id, amount: order.amount, currency: order.currency };
    } catch (err) {
      console.error('Failed to create Razorpay subscription order:', err);
      throw new Error('Subscription payment initialization failed.');
    }
  }

  /**
   * Verify signature of Razorpay webhook
   */
  verifyWebhookSignature(reqBody, signature) {
    const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
    if (!webhookSecret) return false;

    const expectedSignature = crypto
      .createHmac('sha256', webhookSecret)
      .update(reqBody) // MUST BE RAW STRINGIFIED BODY
      .digest('hex');

    return expectedSignature === signature;
  }

  /**
   * Handle Razorpay generic webhook
   */
  async handleWebhook(event) {
    const eventId = event.id;

    // 1. Idempotency Check
    const { data: existing } = await supabase
      .from('webhook_events')
      .select('id')
      .eq('event_id', eventId)
      .single();

    if (existing) {
      console.log(`[PaymentService] Webhook ${eventId} already processed. Skipping.`);
      return true; // Already processed
    }

    // 2. Lock event
    await supabase.from('webhook_events').insert({
      event_id: eventId,
      event_type: event.event,
      payload: event
    });

    console.log(`[PaymentService] Processing webhook ${event.event} (${eventId})`);

    // 3. Process
    switch (event.event) {
      case 'payment.captured':
        await this._handlePaymentCaptured(event.payload.payment.entity);
        break;
      // case 'subscription.charged':
      //   await this._handleSubscriptionCharged(event.payload.subscription.entity);
      //   break;
      default:
        console.log(`[PaymentService] Unhandled event type: ${event.event}`);
    }

    return true;
  }

  async _handlePaymentCaptured(payment) {
    const orderId = payment.order_id;
    if (!orderId) return;

    // Fetch the original transaction securely
    const { data: transaction, error: txError } = await supabase
      .from('payment_transactions')
      .select('*')
      .eq('razorpay_order_id', orderId)
      .single();

    if (txError || !transaction) {
      console.error(`[PaymentService] Could not find transaction for order ${orderId}`);
      return;
    }

    if (transaction.status === 'CAPTURED') {
      return; // Idempotent
    }

    // Validate amount matches securely!
    if (transaction.amount_inr_paise !== payment.amount) {
      console.error(`[PaymentService] Amount mismatch for order ${orderId}. Expected ${transaction.amount_inr_paise}, got ${payment.amount}`);
      return;
    }

    // Determine credits
    let creditsAdded = 0;
    if (transaction.type === 'TOPUP') {
      creditsAdded = Math.floor(payment.amount / 20);
    } else {
      if (transaction.amount_inr_paise === 249900) creditsAdded = 10000;
      else if (transaction.amount_inr_paise === 799900) creditsAdded = 50000;
    }

    if (transaction.type === 'TOPUP') {
      // Atomically capture & credit topup
      const { error: updateError } = await supabase.rpc('process_topup_payment', {
        p_transaction_id: transaction.id,
        p_payment_id: payment.id,
        p_profile_id: transaction.profile_id,
        p_credits: creditsAdded
      });

      if (updateError) {
        console.error(`[PaymentService] Failed to process topup payment in DB:`, updateError);
        throw updateError;
      }
    } else {
      // Process Subscription Creation or Renewal
      // 1. Update payment transaction
      const { error: txErr } = await supabase
        .from('payment_transactions')
        .update({
          status: 'CAPTURED',
          razorpay_payment_id: payment.id,
          credits_added: creditsAdded,
          updated_at: new Date().toISOString()
        })
        .eq('id', transaction.id)
        .eq('status', 'CREATED');
        
      if (txErr) throw txErr;

      // 2. Derive tier from transaction amount
      let tier = 'STARTER';
      if (transaction.amount_inr_paise === 249900) tier = 'SCALE';
      else if (transaction.amount_inr_paise === 799900) tier = 'GROWTH';

      // 3. Upsert subscriptions table
      const { error: subErr } = await supabase
        .from('subscriptions')
        .upsert({
          profile_id: transaction.profile_id,
          plan_tier: tier,
          status: 'ACTIVE',
          current_period_start: new Date().toISOString(),
          current_period_end: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
          updated_at: new Date().toISOString()
        }, { onConflict: 'profile_id' });

      if (subErr) throw subErr;

      // 4. Ledger Accounting for Plan Upgrade/Renewal
      
      // Expire any existing free tier credits instantly
      await supabase
        .from('credit_balances')
        .update({ amount: 0, updated_at: new Date().toISOString() })
        .eq('profile_id', transaction.profile_id)
        .eq('type', 'FREE');

      // Insert new isolated batch for this plan period
      const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
      const { error: ledgerInsertErr } = await supabase
        .from('credit_balances')
        .insert({
          profile_id: transaction.profile_id,
          amount: creditsAdded,
          type: 'PLAN',
          expires_at: expiresAt
        });
      if (ledgerInsertErr) throw ledgerInsertErr;

      // Sync UI totals
      const { data: sumData } = await supabase
        .from('credit_balances')
        .select('amount')
        .eq('profile_id', transaction.profile_id)
        .in('type', ['FREE', 'PLAN'])
        .gt('amount', 0)
        .or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`);

      const totalMonthly = (sumData || []).reduce((acc, row) => acc + row.amount, 0);

      const { error: profileErr } = await supabase
        .from('profiles')
        .update({
          monthly_credits: totalMonthly
        })
        .eq('id', transaction.profile_id);

      if (profileErr) throw profileErr;

      // 5. Log to credit_transactions
      const { error: ledgerErr } = await supabase
        .from('credit_transactions')
        .insert({
          profile_id: transaction.profile_id,
          amount: creditsAdded,
          description: `Subscription Plan Activated: ${tier} (Tx: ${payment.id})`
        });

      if (ledgerErr) throw ledgerErr;

      console.log(`✅ [PaymentService] Successfully captured subscription payment for tier ${tier} to ${transaction.profile_id}`);
    }

    // Emit Realtime Update to UI
    try {
      const SocketManager = require('../sockets/SocketManager');

      // Push wallet balance update
      SocketManager.emitWalletUpdated(transaction.profile_id, {
        event: transaction.type === 'TOPUP' ? 'topup_processed' : 'subscription_processed',
        creditsAdded
      });

      // Push the new ledger row so the transaction timeline updates instantly
      const { data: newTx } = await supabase
        .from('credit_transactions')
        .select('*')
        .eq('profile_id', transaction.profile_id)
        .order('created_at', { ascending: false })
        .limit(1)
        .single();

      if (newTx) {
        SocketManager.emitTransactionCreated(transaction.profile_id, newTx);
      }
    } catch (socketErr) {
      console.error(`[PaymentService] Failed to emit socket event:`, socketErr);
    }
  }
}

module.exports = new PaymentService();
