// Follow-ups: who to contact and what to say. HQ only prepares the message; WhatsApp or the mail app opens
// with it filled in, and the owner decides whether to send. No discounts or promises are written for them.
export type FollowKind = "checkout" | "balance" | "app_checkout" | "low_credits" | "renewal" | "lead";
export type Person = {
  key: string; kind: FollowKind; name: string | null; email: string | null; phone: string | null;
  about: string; detail: string; at: string; amount: number | null; link: string | null;
};
export const KIND_LABEL: Record<FollowKind, string> = {
  checkout: "Left at checkout", balance: "Balance due", app_checkout: "Left at checkout", low_credits: "Low on credits", renewal: "Renewal at risk", lead: "New lead",
};
const APP = "https://creatorflowai.prodxstore.com";

/** Digits for wa.me with a country code, or null when the number can't be used. Bare 10-digit numbers are Indian. */
export function waNumber(raw: string | null | undefined): string | null {
  const text = (raw ?? "").trim();
  let d = text.replace(/\D/g, "");
  if (!text.startsWith("+") && d.length === 11 && d.startsWith("0")) d = d.slice(1);
  if (d.length === 10 && !text.startsWith("+")) return /^[6-9]/.test(d) ? `91${d}` : null;
  return d.length >= 11 && d.length <= 15 ? d : null;
}

export function message(p: Person): { subject: string; text: string } {
  const hi = `Hi${p.name ? ` ${p.name.trim().split(/\s+/)[0]}` : ""},`;
  const bye = "Thanks,\nProdXStore";
  const at = p.link ? `\n${p.link}` : "";
  switch (p.kind) {
    case "checkout": return { subject: `Your ${p.about} order`, text: `${hi}\n\nYou started buying ${p.about} but the payment didn't finish. If something went wrong, reply here and I'll help.\n\nYou can complete it here:${at}\n\n${bye}` };
    case "balance": return { subject: `Balance for ${p.about}`, text: `${hi}\n\nThank you for your deposit on ${p.about}. You can pay the remaining balance here:${at}\n\nReply here if you have any questions.\n\n${bye}` };
    case "app_checkout": return { subject: "Your CreatorFlow AI payment", text: `${hi}\n\nYou opened a CreatorFlow AI payment but it didn't finish. If something went wrong, reply here and I'll help.\n\nYou can try again here:\n${APP}/billing\n\n${bye}` };
    case "low_credits": return { subject: "Your CreatorFlow AI credits are running low", text: `${hi}\n\nThanks for creating with CreatorFlow AI. Your credits are running low, so your next creation may not go through.\n\nYou can see plans and credit packs here:\n${APP}/billing\n\nIf you need help choosing, just reply.\n\n${bye}` };
    case "renewal": return { subject: "Your CreatorFlow AI plan", text: `${hi}\n\nYour CreatorFlow AI plan (${p.about}) may not renew: ${p.detail}. You can check it here so you don't lose access:\n${APP}/billing\n\nReply here if you need help.\n\n${bye}` };
    case "lead": return { subject: "Your 50 faceless video ideas", text: `${hi}\n\nThanks for asking for the 50 faceless video ideas. Did you get a chance to try one?\n\nYou can try CreatorFlow AI with free credits here:\n${APP}\n\nReply here if you get stuck.\n\n${bye}` };
  }
}
export function whatsappLink(p: Person): string | null {
  const n = waNumber(p.phone);
  return n ? `https://wa.me/${n}?text=${encodeURIComponent(message(p).text)}` : null;
}
export function mailLink(p: Person): string | null {
  if (!p.email) return null;
  const m = message(p);
  return `mailto:${encodeURIComponent(p.email)}?subject=${encodeURIComponent(m.subject)}&body=${encodeURIComponent(m.text)}`;
}

type Order = { id: string; product_id: string | null; product_name: string; customer_name: string | null; email: string | null; phone: string | null; total_paise: number; paid_paise: number; status: string; created_at: string; payment_env?: string | null };
type StoreItem = { id: string; slug: string; external_checkout_url: string | null };

/** Store orders worth a follow-up: unpaid for over an hour (unless the buyer paid for it later) and unpaid balances. */
export function storeFollowUps(orders: Order[], products: StoreItem[], days: number, now = Date.now()): Person[] {
  const live = orders.filter((o) => o.payment_env !== "test");
  const who = (o: Order) => (o.email || waNumber(o.phone) || "").toLowerCase();
  const paid = new Set(live.filter((o) => o.status === "paid" || o.status === "partially_paid").map((o) => `${who(o)}|${o.product_name}`));
  const seen = new Set<string>();
  const out: Person[] = [];
  for (const o of [...live].sort((a, b) => b.created_at.localeCompare(a.created_at))) {
    const age = now - Date.parse(o.created_at);
    const base = { name: o.customer_name, email: o.email, phone: o.phone, about: o.product_name, at: o.created_at };
    if (o.status === "partially_paid" && o.total_paise > o.paid_paise) {
      out.push({ ...base, key: `balance:${o.id}`, kind: "balance", amount: (o.total_paise - o.paid_paise) / 100, detail: "Paid the deposit, balance is open", link: `https://pay.prodxstore.com/order/${o.id}` });
    } else if (o.status === "pending" && age > 3_600_000 && age <= days * 86_400_000) {
      const id = `${who(o)}|${o.product_name}`;
      if (!who(o) || paid.has(id) || seen.has(id)) continue;
      seen.add(id);
      const p = products.find((x) => x.id === o.product_id);
      out.push({ ...base, key: `checkout:${o.id}`, kind: "checkout", amount: o.total_paise / 100, detail: "Entered details, didn't pay", link: p ? p.external_checkout_url || `https://pay.prodxstore.com/checkout/${p.slug}` : "https://prodxstore.com" });
    }
  }
  return out;
}
