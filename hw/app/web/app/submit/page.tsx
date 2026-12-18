import { guardPage } from '@/lib/session';
import SubmitForm from './SubmitForm';

export const dynamic = 'force-dynamic';

export default async function SubmitPage() {
  const s = await guardPage(['submitter']);
  return (
    <main>
      <h1>ส่งภาพตู้แช่ (เขต {s.unit})</h1>
      <SubmitForm />
    </main>
  );
}
