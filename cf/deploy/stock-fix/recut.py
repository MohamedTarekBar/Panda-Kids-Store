import re

p = 'orders.js'
s = open(p, encoding='utf-8').read()

old_imp = "import { sweepHolds } from './_hold.js';"
assert old_imp in s
s = s.replace(old_imp, old_imp + "\nimport { demandOf, stockFitWhere, stockShortfall } from './_stockfit.js';")

m = re.search(r"VALUES \((?P<ph>\?(?:,\?){24})\)", s)
assert m, 'placeholder list not found'
ph = m.group('ph')

start = s.index("    let r;\n    try { r = await env.DB.prepare(")
end_marker = "    const oid = r.meta.last_row_id;\n"
end = s.index(end_marker) + len(end_marker)

new_block = """    // The order and its items go in one transaction, and the availability check is the INSERT's own
    // WHERE clause: at the instant of the write, stock minus what the other open orders hold must
    // still cover every line. Two shoppers tapping "order" on the last unit cannot both win, and the
    // loser gets the same out_of_stock answer the read above would have given it.
    const fit = stockFitWhere(demandOf(lines));
    const write = [
      env.DB.prepare(
        `INSERT INTO orders (code,customer_name,phone,governorate,address,notes,subtotal,shipping_fee,discount,coupon,total,lat,lng,address_type,delivery_window,customer_id,address_id,payment_method,payment_status,device_id,flag,recipient_name,alt_phone,delivery_note,idem_key)
         SELECT PH WHERE ${fit.sql}`
      ).bind(code, name, phone, gov, addr, notes, subtotal, fee, discount, coupon || null, total, hasLoc ? lat : null, hasLoc ? lng : null, addrType, delWindow, custId, null, payMethod, payStatus, dev || null, flagTxt, recipientName || null, altPhone || null, deliveryNote || null, idem || null, ...fit.binds),
    ];
    for (const l of lines) {
      // the row this batch just inserted: newest id for this code, so a reused code can never
      // attach someone else's items
      write.push(env.DB.prepare('INSERT INTO order_items (order_id,product_id,code,name,size,color,variant_id,qty,price) SELECT id,?,?,?,?,?,?,?,? FROM orders WHERE id=(SELECT MAX(id) FROM orders WHERE code=?)')
        .bind(l.product_id, l.code, l.name, l.size, l.color, l.variant_id, l.qty, l.price, code));
    }
    let r;
    try { r = await env.DB.batch(write); } catch (e) {
      // the unique index on idem_key stays the last line of defence against a double submit
      if (idem && /UNIQUE|constraint/i.test(String(e && e.message))) { const ro = await env.DB.prepare('SELECT id, code, total, shipping_fee, discount, payment_method, payment_status FROM orders WHERE idem_key=?').bind(idem).first(); if (ro) return dupOf(ro); }
      throw e;
    }
    if (!r || !r[0] || !r[0].meta || r[0].meta.changes !== 1) {
      // another order took the stock between the read above and this write: name the line that lost
      return json({ error: 'out_of_stock', ...(await stockShortfall(env, lines)) }, 400);
    }
    if (guard.flag) ctx.waitUntil(logActivity(env, 'النظام', '', 'zone', 'flagged', code, `طلب ${code} اتعلّم للمراجعة (${guard.flag})`));
    const oid = r[0].meta.last_row_id;
""".replace('PH', ph)
s = s[:start] + new_block + s[end:]

old_items = """    for (const l of lines) {
      await env.DB.prepare('INSERT INTO order_items (order_id,product_id,code,name,size,color,variant_id,qty,price) VALUES (?,?,?,?,?,?,?,?,?)')
        .bind(oid, l.product_id, l.code, l.name, l.size, l.color, l.variant_id, l.qty, l.price).run();
    }
"""
assert old_items in s
s = s.replace(old_items, "")
open(p, 'w', encoding='utf-8').write(s)
print('orders.js re-cut; placeholders:', ph.count('?'), 'batch calls:', s.count('env.DB.batch'))
