from django.urls import include, path

from .console import case_detail_console, case_queue_console
from .dashboard import agents, refund_options
from .views import (
    case_reopen,
    case_reply,
    cases_collection,
    faqs,
    staff_case_action,
    staff_cases_list,
)

urlpatterns = [
    path("", include("apps.support.finance_urls")),
    path("account/support/faqs", faqs),
    path("account/support/cases", cases_collection),
    path("account/support/cases/reply", case_reply),
    path("account/support/cases/reopen", case_reopen),
    path("staff/support/cases", staff_cases_list),
    path("staff/support/cases/action", staff_case_action),
    path("staff/support/agents", agents),
    path("staff/support/refund-options", refund_options),
    path("staff/console/cases", case_queue_console),
    path("staff/console/cases/detail", case_detail_console),
]
