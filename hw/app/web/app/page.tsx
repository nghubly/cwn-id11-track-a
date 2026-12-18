import { redirect } from 'next/navigation';
import { homeForRole } from '@/lib/auth';
import { pageSession } from '@/lib/session';

export default async function Home() {
  const s = await pageSession();
  redirect(s ? homeForRole(s.role) : '/login');
}
