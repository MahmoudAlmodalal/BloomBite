"""Localized FAQ entries and support topic metadata."""

from .models import SupportCase

TOPIC_LABELS = {
    SupportCase.Topic.MISSING_ITEM: {
        "en": "Missing item",
        "ar": "صنف مفقود",
    },
    SupportCase.Topic.WRONG_ORDER: {
        "en": "Wrong order",
        "ar": "طلب غير مطابق",
    },
    SupportCase.Topic.QUALITY: {
        "en": "Food quality",
        "ar": "جودة الطعام",
    },
    SupportCase.Topic.DELIVERY_ISSUE: {
        "en": "Delivery issue",
        "ar": "مشكلة في التوصيل",
    },
    SupportCase.Topic.PAYMENT_REFUND: {
        "en": "Payment or refund",
        "ar": "الدفع أو الاسترداد",
    },
    SupportCase.Topic.OTHER: {
        "en": "Other",
        "ar": "أخرى",
    },
}

_FAQS = (
    {
        "id": "delivery-delay",
        "topic": SupportCase.Topic.DELIVERY_ISSUE,
        "relevant_statuses": ("accepted", "preparing", "ready", "out_for_delivery", "delivery_review"),
        "question": {
            "en": "Where is my order or why is delivery delayed?",
            "ar": "أين طلبي أو لماذا تأخر التوصيل؟",
        },
        "answer": {
            "en": "Open your order details to check the latest kitchen and delivery status. If the order stays delayed or shows delivery under review, open a private support case linked to that order.",
            "ar": "افتح تفاصيل طلبك للاطلاع على آخر حالة للمطعم والتوصيل. إذا استمر التأخير أو ظهر أن التوصيل قيد المراجعة، افتح طلب دعم خاصًا مرتبطًا بهذا الطلب.",
        },
    },
    {
        "id": "missing-or-wrong-items",
        "topic": SupportCase.Topic.MISSING_ITEM,
        "relevant_statuses": ("delivered",),
        "question": {
            "en": "An item is missing or I received the wrong order",
            "ar": "يوجد صنف مفقود أو استلمت طلبًا غير مطابق",
        },
        "answer": {
            "en": "Select the affected order and tell us which item was missing or swapped in a single private message. Keep your order reference handy so our team can review it quickly.",
            "ar": "اختر الطلب المعني وأخبرنا بالصنف المفقود أو غير المطابق في رسالة خاصة واحدة. احتفظ برقم الطلب لتمكين فريقنا من مراجعته بسرعة.",
        },
    },
    {
        "id": "food-quality",
        "topic": SupportCase.Topic.QUALITY,
        "relevant_statuses": ("delivered",),
        "question": {
            "en": "How do I report a food quality or packaging issue?",
            "ar": "كيف أبلّغ عن مشكلة في جودة الطعام أو التغليف؟",
        },
        "answer": {
            "en": "Open a support case from your order and describe what arrived wrong or damaged. Your message stays private between your account and the support team.",
            "ar": "افتح طلب دعم من طلبك وصف المشكلة التي واجهتها في الطعام أو التغليف. تبقى رسالتك خاصة بين حسابك وفريق الدعم.",
        },
    },
    {
        "id": "wrong-order-help",
        "topic": SupportCase.Topic.WRONG_ORDER,
        "relevant_statuses": ("delivered", "failed"),
        "question": {
            "en": "What should I do if my order could not be delivered?",
            "ar": "ماذا أفعل إذا تعذّر توصيل طلبي؟",
        },
        "answer": {
            "en": "Check the timeline on your order receipt for the latest delivery update. If you still need help or believe the order details were wrong, send us a private message linked to that order.",
            "ar": "راجع سجل الحالة في إيصال طلبك لمعرفة آخر تحديث للتوصيل. إذا كنت لا تزال بحاجة إلى مساعدة أو لاحظت خطأ في الطلب، أرسل لنا رسالة خاصة مرتبطة به.",
        },
    },
    {
        "id": "cancel-and-refund",
        "topic": SupportCase.Topic.PAYMENT_REFUND,
        "relevant_statuses": ("awaiting_payment", "awaiting_acceptance", "cancelled", "rejected", "expired", "failed"),
        "question": {
            "en": "How do cancellations and refunds work?",
            "ar": "كيف تتم عمليات الإلغاء والاسترداد؟",
        },
        "answer": {
            "en": "You can cancel directly from your order page before the restaurant accepts it. After acceptance, submit a cancellation request on the order or open a support case for payment and refund questions.",
            "ar": "يمكنك الإلغاء مباشرة من صفحة الطلب قبل قبوله من المطعم. وبعد القبول، أرسل طلب إلغاء من صفحة الطلب أو افتح طلب دعم لأي استفسار عن الدفع أو الاسترداد.",
        },
    },
    {
        "id": "private-case-tracking",
        "topic": SupportCase.Topic.OTHER,
        "relevant_statuses": (),
        "question": {
            "en": "How do I return to my support case later?",
            "ar": "كيف أعود إلى طلب الدعم لاحقًا؟",
        },
        "answer": {
            "en": "After you submit an issue, we give you a stable case reference starting with SC-. Sign in to the same account and open the Help page to view your case history or look up that reference privately.",
            "ar": "بعد إرسال المشكلة تحصل على مرجع ثابت يبدأ بـ SC-. سجّل الدخول بالحساب نفسه وافتح صفحة المساعدة لعرض سجل طلباتك أو البحث بالمرجع بشكل خاص.",
        },
    },
)


def list_topics(locale):
    return [
        {"value": topic.value, "label": TOPIC_LABELS[topic][locale]}
        for topic in SupportCase.Topic
    ]


def list_faqs(locale):
    return {
        "locale": locale,
        "faqs": [
            {
                "id": entry["id"],
                "topic": entry["topic"].value,
                "relevant_statuses": list(entry["relevant_statuses"]),
                "question": entry["question"][locale],
                "answer": entry["answer"][locale],
            }
            for entry in _FAQS
        ],
        "topics": list_topics(locale),
    }
