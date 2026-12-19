-- Default store configuration + the four initial categories.
-- No products, orders, customers or statistics are seeded.
INSERT OR IGNORE INTO settings (key, value) VALUES
 ('store_name','زيزو أونلاين'),
 ('store_name_en','ZIZO ONLINE'),
 ('tagline','كل احتياجاتك في مكان واحد'),
 ('description','فواكه وخضروات طازجة، وجبن وألبان بلدي، ومنتجات فلاحية أصيلة من الريف المصري إلى باب بيتك.'),
 ('about','زيزو أونلاين متجر متخصص في الفواكه والخضروات الطازجة والمنتجات الفلاحية الأصيلة. نختار منتجاتنا بعناية من المزارع والقرى مباشرة، ونجهّزها بتسوق بسهولة لتصل إليك طازجة كما لو اشتريتها بنفسك من السوق.'),
 ('phone',''),
 ('whatsapp',''),
 ('address',''),
 ('facebook',''),
 ('instagram',''),
 ('tiktok',''),
 ('youtube',''),
 ('logo_url',''),
 ('hero_title','كل اللي بيتك محتاجه… في مكان واحد'),
 ('hero_subtitle','تسوق احتياجات البيت اليومية من منتجات غذائية ومشروبات ومنظفات وعناية شخصية وأكثر.'),
 ('hero_image_url',''),
 ('hero_image_mobile_url',''),
 ('hero_fallback_url','/img/hero-fallback.svg'),
 ('delivery_info','التوصيل لجميع المناطق المتاحة. يتم تأكيد موعد التوصيل هاتفياً.'),
 ('delivery_fee','30'),
 ('free_delivery_over','0'),
 ('min_order','0'),
 ('delivery_areas','[]'),
 ('opening_hours','يومياً من 8 صباحاً حتى 10 مساءً'),
 ('payment_methods','[{"code":"cod","label":"الدفع عند الاستلام","enabled":true},{"code":"vodafone_cash","label":"فودافون كاش","enabled":false},{"code":"instapay","label":"إنستاباي","enabled":false}]'),
 ('banners','[]'),
 ('why_us','[{"title":"اختيارات متنوعة","text":"تشكيلة متنوعة من المنتجات التي تحتاجها الأسرة يومياً."},{"title":"عروض وأسعار مميزة","text":"تابع عروضنا واكتشف قيمة أفضل مع كل طلب."},{"title":"نظافة وأمانة","text":"تصفح الأقسام والمنتجات وأكمل طلبك بخطوات بسيطة."},{"title":"خدمة توصيل","text":"اطلب من هاتفك واستلم مشترياتك حسب مناطق التوصيل المتاحة."}]');

INSERT OR IGNORE INTO categories (id, name_ar, name_en, slug, description, sort_order) VALUES
 (1,'الفواكه','Fruits','fruits','فواكه طازجة موسمية ومستوردة عند توفرها',1),
 (2,'الخضروات','Vegetables','vegetables','خضروات طازجة وورقيات وخضار الموسم',2),
 (3,'منتجات الألبان والجبن','Dairy & Cheese','dairy-cheese','جبنة قديمة وقريش وبيضاء بلدي ومنتجات ألبان',3),
 (4,'المنتجات الفلاحية والبلدي','Farm Products','farm-products','سمن صعيدي وعسل نحل وزيت زيتون بكر ومنتجات بلدي',4);
