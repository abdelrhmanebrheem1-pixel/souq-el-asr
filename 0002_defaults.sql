-- Default store configuration + the four initial categories.
-- No products, orders, customers or statistics are seeded.
INSERT OR IGNORE INTO settings (key, value) VALUES
 ('store_name','سوق العصر'),
 ('store_name_en','SOUQ EL ASR'),
 ('tagline','من أرضنا لبيتك'),
 ('description','فواكه وخضروات طازجة، وجبن وألبان بلدي، ومنتجات فلاحية أصيلة من الريف المصري إلى باب بيتك.'),
 ('about','سوق العصر متجر متخصص في الفواكه والخضروات الطازجة والمنتجات الفلاحية الأصيلة. نختار منتجاتنا بعناية من المزارع والقرى مباشرة، ونجهّزها بنظافة وأمانة لتصل إليك طازجة كما لو اشتريتها بنفسك من السوق.'),
 ('phone',''),
 ('whatsapp',''),
 ('address',''),
 ('facebook',''),
 ('instagram',''),
 ('tiktok',''),
 ('youtube',''),
 ('logo_url',''),
 ('hero_title','طازج من الأرض… لباب بيتك'),
 ('hero_subtitle','فواكه، خضروات، جبنة قريش وبلدي، سمن فلاحي، عسل نحل وزيت زيتون بكر.'),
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
 ('why_us','[{"title":"طازج كل يوم","text":"نستلم الفاكهة والخضار يومياً ونجهّز طلبك على أيدينا."},{"title":"من المزرعة مباشرة","text":"جبنة وسمن وعسل من منتجين فلاحين نثق في جودتهم."},{"title":"نظافة وأمانة","text":"تعبئة نظيفة، وميزان أمين، وأسعار واضحة قبل الطلب."},{"title":"توصيل لباب البيت","text":"اطلب من الموبايل واستلم طلبك في موعد يناسبك."}]');

INSERT OR IGNORE INTO categories (id, name_ar, name_en, slug, description, sort_order) VALUES
 (1,'الفواكه','Fruits','fruits','فواكه طازجة موسمية ومستوردة عند توفرها',1),
 (2,'الخضروات','Vegetables','vegetables','خضروات طازجة وورقيات وخضار الموسم',2),
 (3,'منتجات الألبان والجبن','Dairy & Cheese','dairy-cheese','جبنة قديمة وقريش وبيضاء بلدي ومنتجات ألبان',3),
 (4,'المنتجات الفلاحية والبلدي','Farm Products','farm-products','سمن صعيدي وعسل نحل وزيت زيتون بكر ومنتجات بلدي',4);
