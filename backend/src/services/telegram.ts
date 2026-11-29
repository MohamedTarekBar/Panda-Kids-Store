import type { AppConfig } from '../config.js';
import type { OrderDoc } from '../models/Order.js';

/**
 * Telegram order notifications. No-op (logged, never thrown) when the bot
 * token/chat id are not configured, so local dev and tests need nothing.
 */
export async function notifyOrderCreated(order: OrderDoc, config: AppConfig, log: (msg: string) => void): Promise<void> {
  if (!config.telegramBotToken || !config.telegramChatId) {
    log(`telegram not configured; skipping notification for order ${order.number}`);
    return;
  }
  const lines = [
    `🐼 طلب جديد ${order.number}`,
    `العميل: ${order.guest?.name || '(مسجل)'} - ${order.guest?.phone}`,
    `الإجمالي: ${order.total} جنيه (${order.payment.method})`,
    `المنتجات: ${order.items.map((i) => `${i.name} ×${i.qty}`).join(', ')}`,
  ];
  try {
    const res = await fetch(`https://api.telegram.org/bot${config.telegramBotToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: config.telegramChatId, text: lines.join('\n') }),
    });
    if (!res.ok) log(`telegram notification failed: HTTP ${res.status}`);
  } catch (err) {
    log(`telegram notification error: ${(err as Error).message}`);
  }
}
