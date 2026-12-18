// Next.js instrumentation hook · register() ถูกเรียกครั้งเดียวตอน server process เริ่ม
// 1) migration + seed บัญชี (B14 · ลองจน DB พร้อม) 2) เริ่ม Dispatcher (B07 · กันซ้ำด้วย globalThis · worker ลองใหม่เองถ้า DB ยังไม่พร้อม)
// ใช้รูป `if (NEXT_RUNTIME === 'nodejs') { await import(...) }` เพื่อไม่ให้ bundle ของ edge ดึง node:* / pg เข้าไป
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { ensureReady } = await import('./lib/bootstrap');
    void ensureReady();
    const { startDispatcher } = await import('./lib/dispatcher');
    startDispatcher();
  }
}
