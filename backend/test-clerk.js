require('dotenv').config();
const { clerkClient } = require('@clerk/clerk-sdk-node');

async function testClerk() {
  try {
    const clerkId = 'user_3DwvnRDqUfE9BueHM5qBfi3OEG1';
    console.log('Fetching clerk user:', clerkId);
    const user = await clerkClient.users.getUser(clerkId);
    console.log('Clerk User resolved:');
    console.log('Email:', user.emailAddresses?.[0]?.emailAddress);
    console.log('First Name:', user.firstName);
    console.log('Last Name:', user.lastName);
  } catch (err) {
    console.error('Error fetching clerk user:', err);
  }
}

testClerk();
