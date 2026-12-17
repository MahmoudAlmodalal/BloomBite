# Diagrams | تدفق الكتالوج

هذه الرسومات تصف التصميم المقترح. التطبيق الحالي لا ينفّذ هذه الاستدعاءات. النص تحت كل رسم مرجع سريع إذا عارض Markdown لا يدعم Mermaid.

## حدود النظام

```mermaid
flowchart LR
    Web[Next.js] -->|Read JSON| API[Catalog API v1]
    Flutter[Flutter] -->|Read JSON| API
    API -->|Read catalog| DB[(Catalog database)]
    Seed[Staging seed] -.->|Load demo dataset| DB
```

Next.js وFlutter يقرآن من API واحدة. تهيئة البيانات التجريبية خطوة منفصلة عن الواجهتين. ما رسمنا منفذ إدارة نهائي لأن هوية محرّر المنيو لسه مفتوحة.

## علاقات البيانات

```mermaid
erDiagram
    direction LR
    RESTAURANTS ||--o{ MENU_SECTIONS : contains
    MENU_SECTIONS ||--o{ MENU_ITEMS : contains
    RESTAURANTS {
        uuid id PK
        string slug UK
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

المطعم ممكن يكون بدون أقسام والقسم ممكن يكون بدون أصناف؛ السجل الابن دائماً له أب واحد. الرسم يعرض مفاتيح وأعمدة مختارة؛ القائمة الكاملة والقيود في [DB.md](DB.md).

## رحلة فتح المنيو

```mermaid
sequenceDiagram
    actor Reader
    participant Client as Next.js or Flutter
    participant API as Catalog API
    participant DB as Catalog database
    Reader->>Client: Open list
    Client->>API: GET /api/v1/restaurants
    API->>DB: Read visible restaurants
    DB-->>API: Ordered rows
    API-->>Client: 200 items
    opt A restaurant is selected
        Reader->>Client: Open restaurant
        Client->>API: GET /api/v1/restaurants/{slug}
        API->>DB: Read visible menu
        alt Visible restaurant
            DB-->>API: Ordered menu
            API-->>Client: 200 restaurant and sections
            Client-->>Reader: Show localized menu
        else Hidden or missing
            DB-->>API: No visible restaurant
            API-->>Client: 404 restaurant_not_found
            Client-->>Reader: Show unavailable
        end
    end
```

يستبدل العميل `{slug}` بقيمة مثل `samboro-ramen`. إذا تعذّر الاتصال بالخدمة أو تعطل مصدر البيانات، تعرض الواجهة خطأً قابلاً لإعادة المحاولة، كما هو موضّح في [API.md](API.md).

