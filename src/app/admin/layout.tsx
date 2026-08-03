import { redirect } from 'next/navigation';
import { getCurrentUserInfo } from '@/lib/auth';
import { Sidebar } from '@/components/Sidebar';

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const userInfo = await getCurrentUserInfo();

  if (!userInfo || userInfo.role !== 'admin') {
    redirect('/dashboard');
  }

  return (
    <div className="flex min-h-screen bg-gray-50 text-gray-900 font-sans selection:bg-primary-100 selection:text-primary-900">
      <Sidebar role="admin" />
      <main className="flex-1 lg:ml-[240px]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-[72px] lg:pt-8 pb-8">
          {children}
        </div>
      </main>
    </div>
  );
}
