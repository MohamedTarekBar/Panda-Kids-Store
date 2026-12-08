# ملخص المراجعة التقنية — Panda Kids

**تاريخ المراجعة:** 9 ديسمبر 2026. **الموقع الحالي شغّال ولم نغيّر فيه أي شيء.**

## الخلاصة في سطر

المتجر الحالي مبني صح ومش نموذج تجريبي: كتالوج ومتغيّرات ومخزون وأوردرات وسجل حالات وعملاء وكوبونات وشحن
وتقارير وصلاحيات موظفين. الناقص فعليًا أربع حاجات صغيرة، مش إعادة بناء.

## الثمانية اللي طلبتهم

| # | الطلب | الحالة | المطلوب |
| --- | --- | --- | --- |
| 1 | متغيّرات المنتج (مقاس، لون، مخزون لكل متغيّر) | ✅ موجود | لا شيء |
| 2 | مخزون ما يبيعش أكتر من المتاح لو دخل أوردرين في نفس اللحظة | ⚠️ ناقص جزء | تعديل الخصم ليكون مشروط بالمخزون + قفل للأوردر كله. يوم إلى يومين |
| 3 | أوردرات بحالات وسجل حالات كامل | ✅ موجود | لا شيء |
| 4 | عملاء بتاريخ أوردراتهم | ✅ موجود | لا شيء |
| 5 | كوبونات | ✅ موجود | لا شيء |
| 6 | مناطق وأسعار شحن للقاهرة والجيزة | ✅ موجود | لا شيء |
| 7 | تقارير: مبيعات، الأكثر مبيعًا، مبيعات حسب المحافظة | ⚠️ موجود جزئيًا | شاشة تقرير واحدة بالتاريخ مع تصدير. يوم إلى يومين |
| 8 | أدوار وصلاحيات للموظفين | ⚠️ موجود جزئيًا | جدول أدوار وصلاحيات وفحص لكل شاشة. ٢ إلى ٣ أيام |

## التكلفة

صفر جنيه شهريًا على Cloudflare (Workers + D1). الحد المجاني ١٠٠ ألف طلب و٥ مليون قراءة قاعدة بيانات في
اليوم. مرة واحدة، يوم ٥ ديسمبر، القراءات خلصت والمتجر وقف ساعة. لو تكرر: خطة Workers بـ٥ دولار شهريًا
ترفع الحدود، ومش مطلوبة دلوقتي.

## المخاطر اللي لازم تعرفها

1. **حد القراءات المجاني** هو أضعف نقطة في المنصة. الحل ببلاش: كاش قصير للكتالوج + النسخة الثابتة
   الاحتياطية الموجودة، ومتابعة العدّاد.
2. **لوحة الإدارة** مكتوبة HTML/JS مباشر من غير فريمورك، فتعديلها سهل لكن كل شاشة جديدة بتتكتب من الأول.
3. **النسخة اللي عندنا من الكود أقدم من اللي شغّال**: فيه مسارات شغالة على السيرفر
   (`suppliers`, `purchase-orders`, `bosta`) مش موجودة في النسخة اللي في إيدينا. أي شغل عليها يبدأ بسحب
   الكود الشغّال.

---

# Audit summary (English)

Stack confirmed: Cloudflare Workers + D1, 0 EGP per month at today's volume; the only paid step is Workers
Paid at 5 USD per month if the free daily read limit is hit again.

Of the eight approved items, five are already built and working in production (variants with per-variant
stock, orders with a full status history, customers with order history, coupons, Cairo and Giza shipping
zones). Three need work: the stock decrement clamps at zero instead of refusing, so two simultaneous orders
for the last unit can oversell (1 to 2 days); there is no single sales report with best sellers and sales by
governorate plus export (1 to 2 days); and staff permissions are checked by area, not by role and module
(2 to 3 days).

Total: about 5 to 8 working days, all inside the free tier, with the storefront untouched throughout.

Full evidence is in `CURRENT_ARCHITECTURE.md`, `EXISTING_API_DOCUMENTATION.md`, `DATABASE_SCHEMA.md`,
`FRONTEND_INTEGRATION_MAP.md` and `IMPLEMENTATION_ROADMAP.md` in this folder.
