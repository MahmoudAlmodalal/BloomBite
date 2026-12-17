# Diagrams | تدفق الكتالوج

تقرأ الواجهتان قائمة المطاعم والمنيو من الخدمة. تبقى بيانات البحث والطلب والسلة محلية للمعاينة.

## حدود النظام

```mermaid
flowchart LR
    Browser[Web browser] -->|Open page| Web[Next.js server]
    Web -->|GET JSON| API[Catalog API v1]
    Flutter[Flutter] -->|GET JSON| API
    API -->|Read catalog| DB[(Catalog database)]
    Seed[Test seed] -.->|Load demo data| DB
```

في الويب، خادم Next.js يقرأ الكتالوج لعرض الصفحة؛ Flutter يقرأ API مباشرة. الـseed للاختبار ولا يمر عبر API القراءة. ما رسمنا مسار إدارة لأن صاحب القائمة لسه غير محسوم.

## علاقات البيانات

```mermaid
erDiagram
    direction LR
    RESTAURANTS ||--o{ MENU_SECTIONS : contains
    MENU_SECTIONS ||--o{ MENU_ITEMS : contains
    RESTAURANTS {
        uuid id PK
        string slug UK
        int sort_order
        boolean is_visible
    }
    MENU_SECTIONS {
        uuid id PK
        uuid restaurant_id FK
        int sort_order
        boolean is_visible
    }
    MENU_ITEMS {
        uuid id PK
        uuid section_id FK
        decimal price_amount
        string currency
        int sort_order
        boolean is_visible
    }
```

القسم يتبع لمطعم واحد والصنف لقسم واحد؛ الأب ممكن ما يكون له أبناء. حقول النص والصور والقيود في [DB.md](DB.md).

## رحلة فتح المنيو

```mermaid
sequenceDiagram
    participant Client as Next.js or Flutter
    participant API as Catalog API
    participant DB as Catalog database
    Client->>API: GET /api/v1/restaurants
    API->>DB: Read visible restaurants
    DB-->>API: Ordered rows
    API-->>Client: 200 items (possibly empty)
    opt Select a restaurant by its slug
        Client->>API: GET /api/v1/restaurants/{slug}
        API->>DB: Read visible restaurant and menu
        alt Visible restaurant
            DB-->>API: Consistent menu snapshot
            API-->>Client: 200 restaurant and sections
        else Hidden or missing
            DB-->>API: No visible restaurant
            API-->>Client: 404 restaurant_not_found
        else Data source unavailable
            DB-->>API: Read failed
            API-->>Client: 503 catalog_unavailable
        end
    end
```

البطاقة تمرّر `slug` من القائمة، مش اسماً مترجماً ولا عنوان بيتزا. القائمة نفسها ممكن تفشل أيضاً. إذا ما وصل رد أو وصل رد خارج العقد، يعرض العميل خطأ عاماً بدل الرجوع للبيانات المحلية. كل الحالات في [API.md](API.md).
