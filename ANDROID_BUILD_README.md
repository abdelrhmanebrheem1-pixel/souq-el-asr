# تطبيق هايبر الطاهرة — بناء Android

هذا الإعداد يضيف غلاف Android باستخدام Capacitor حول متجر الويب الحالي الذي يعمل على Cloudflare Worker.

## معرف التطبيق

- الاسم: هايبر الطاهرة
- Android application ID: `com.hyperaltahara.store`

يجب تأكيد معرف التطبيق قبل أول نشر على Google Play؛ تغييره بعد نشر التطبيق كحزمة مستقلة يتطلب تطبيقًا جديدًا.

## طريقة البناء

من GitHub افتح **Actions** ثم **Build Hyper Altahara Android** ثم **Run workflow**.

- إذا لم تكن أسرار التوقيع الأربعة موجودة، ينتج workflow ملف APK تجريبيًا فقط.
- إذا كانت الأسرار الأربعة موجودة وصحيحة، ينتج ملف AAB موقّعًا داخل Artifact باسم `hyper-altahara-google-play-aab`.

## GitHub Actions secrets

أضف في Settings → Secrets and variables → Actions:

- `KEYSTORE_BASE64`: ملف keystore بصيغة Base64 كسطر واحد.
- `KEYSTORE_PASSWORD`: كلمة مرور ملف keystore.
- `KEY_ALIAS`: اسم المفتاح داخل keystore.
- `KEY_PASSWORD`: كلمة مرور المفتاح.

لا ترفع ملف keystore أو كلمات المرور إلى GitHub أو إلى أي ملف عام. احتفظ بنسخة احتياطية آمنة من ملف keystore وكلمات المرور؛ فقدانها قد يمنع تحديث التطبيق بنفس مفتاح التوقيع.

## ملاحظة مهمة قبل Google Play

هذا الإصدار هو WebView/Capacitor wrapper يعرض الموقع المنشور على Cloudflare، وليس تطبيقًا أصليًا كامل الوظائف. Google Play قد يرفض التطبيقات التي تقتصر على عرض موقع أو تقدم وظائف محدودة. بناء AAB بنجاح لا يعني ضمان قبوله. يجب اختبار تسجيل الدخول والطلبات والروابط والتنقل على جهاز Android حقيقي، واستكمال متطلبات صفحة المتجر وسياسات Google Play.

## عنوان الموقع

الإعداد الحالي يستخدم:

`https://souq-el-asr.landmark1.workers.dev`

إذا تغير عنوان Worker، حدّث `capacitor.config.ts` قبل البناء.
