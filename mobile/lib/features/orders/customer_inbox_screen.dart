import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../identity/customer_screen.dart';
import '../identity/customer_session.dart';
import 'customer_inbox.dart';
import 'live_order_detail_screen.dart';
import 'live_orders_screen.dart';

class CustomerInboxScreen extends StatefulWidget {
  const CustomerInboxScreen({
    super.key,
    required this.session,
    this.controller,
    this.initialFilter = InboxFilter.all,
    this.onOpenOrder,
    this.onTrackOrders,
    this.onSignIn,
  });

  final CustomerSession session;
  final CustomerInboxController? controller;
  final InboxFilter initialFilter;
  final ValueChanged<String>? onOpenOrder;
  final VoidCallback? onTrackOrders;
  final VoidCallback? onSignIn;

  @override
  State<CustomerInboxScreen> createState() => _CustomerInboxScreenState();
}

class _CustomerInboxScreenState extends State<CustomerInboxScreen>
    with WidgetsBindingObserver {
  late final bool _ownsController = widget.controller == null;
  late final CustomerInboxController _controller =
      widget.controller ??
      CustomerInboxController(
        session: widget.session,
        initialFilter: widget.initialFilter,
      );
  String? _activeLocale;
  bool _initialLoadScheduled = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final locale = Localizations.localeOf(context).languageCode == 'en'
        ? 'en'
        : 'ar';
    if (_activeLocale == locale) return;
    _activeLocale = locale;
    final initial = !_initialLoadScheduled;
    _initialLoadScheduled = true;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      if (initial) {
        _controller.load(locale: locale, filter: widget.initialFilter);
      } else {
        _controller.setLocale(locale);
      }
    });
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed && mounted) {
      _controller.load(locale: _activeLocale);
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    if (_ownsController) {
      _controller.dispose();
    }
    super.dispose();
  }

  void _openOrders() {
    if (widget.onTrackOrders != null) {
      widget.onTrackOrders!();
      return;
    }
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => CustomerScreen(
          session: widget.session,
          destination: (_) => LiveOrdersScreen(session: widget.session),
        ),
      ),
    );
  }

  void _openCase(String reference) {
    final session = widget.session;
    final owner = session.user?.id;
    final result = session
        .customerRequest(
          'account/support/cases?reference=${Uri.encodeQueryComponent(reference)}',
        )
        .onError((Exception _, _) => <String, dynamic>{});
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (context) => Scaffold(
          appBar: AppBar(
            title: Text(bbCopy(context, 'طلب الدعم', 'Support case')),
          ),
          body: FutureBuilder<AccountData>(
            future: result,
            builder: (context, snapshot) => ListenableBuilder(
              listenable: session,
              builder: (context, _) {
                if (snapshot.connectionState != ConnectionState.done) {
                  return const Center(child: CircularProgressIndicator());
                }
                final data = snapshot.data;
                if (!session.hasCustomerAccess ||
                    session.user?.id != owner ||
                    data == null ||
                    data['reference'] != reference) {
                  return Center(
                    child: Text(
                      bbCopy(context, 'طلب الدعم غير متاح', 'Case unavailable'),
                    ),
                  );
                }
                return ListView(
                  padding: const EdgeInsets.all(16),
                  children: [
                    Text(reference, textDirection: TextDirection.ltr),
                    for (final message
                        in (data['messages'] as List).whereType<AccountData>())
                      ListTile(
                        title: Text(
                          message['author_role'] == 'customer'
                              ? bbCopy(context, 'أنت', 'You')
                              : bbCopy(context, 'الدعم', 'Support'),
                        ),
                        subtitle: Text(message['body'] as String),
                      ),
                    if (data['resolution_summary'] case final String summary)
                      Text(summary),
                  ],
                );
              },
            ),
          ),
        ),
      ),
    );
  }

  void _openOrder(String orderId) {
    if (widget.onOpenOrder != null) {
      widget.onOpenOrder!(orderId);
      return;
    }
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => CustomerScreen(
          session: widget.session,
          destination: (_) => LiveOrderDetailScreen(
            session: widget.session,
            orderId: orderId,
            onOrders: _openOrders,
            onInbox: () => Navigator.of(context).maybePop(),
          ),
        ),
      ),
    );
  }

  void _openSignIn() {
    if (widget.onSignIn != null) {
      widget.onSignIn!();
      return;
    }
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (signInContext) => CustomerScreen(
          session: widget.session,
          onAuthenticated: () => Navigator.of(signInContext).pop(),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final colors = BloomColors.of(context);
    final isRtl = Directionality.of(context) == TextDirection.rtl;

    return ListenableBuilder(
      listenable: _controller,
      builder: (context, _) {
        final entries = _controller.entries;
        final error = _controller.error;
        final unauthorized =
            !_controller.authenticated ||
            const {'unauthorized', 'forbidden'}.contains(error?.code);

        return Scaffold(
          appBar: AppBar(
            title: Text(bbCopy(context, 'صندوق الإشعارات', 'Inbox')),
            actions: [
              if (_controller.authenticated)
                IconButton(
                  tooltip: bbCopy(context, 'تحديث', 'Refresh'),
                  onPressed: _controller.loading
                      ? null
                      : () => _controller.load(),
                  icon: const Icon(Icons.refresh),
                ),
            ],
          ),
          body: SafeArea(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
                  child: Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    alignment: WrapAlignment.spaceBetween,
                    children: [
                      Wrap(
                        spacing: 8,
                        children: [
                          ChoiceChip(
                            label: Text(bbCopy(context, 'الكل', 'All')),
                            selected: _controller.filter == InboxFilter.all,
                            onSelected: (_) =>
                                _controller.setFilter(InboxFilter.all),
                          ),
                          ChoiceChip(
                            label: Text(bbCopy(context, 'غير مقروء', 'Unread')),
                            selected: _controller.filter == InboxFilter.unread,
                            onSelected: (_) =>
                                _controller.setFilter(InboxFilter.unread),
                          ),
                        ],
                      ),
                      FilledButton.tonal(
                        onPressed: _openOrders,
                        child: Text(
                          bbCopy(context, 'تتبّع طلباتي', 'Track my orders'),
                        ),
                      ),
                    ],
                  ),
                ),
                Expanded(
                  child: _buildBody(
                    context,
                    colors,
                    isRtl,
                    entries: entries,
                    error: error,
                    unauthorized: unauthorized,
                  ),
                ),
              ],
            ),
          ),
        );
      },
    );
  }

  Widget _buildBody(
    BuildContext context,
    BloomColors colors,
    bool isRtl, {
    required List<InboxEntry> entries,
    required AccountError? error,
    required bool unauthorized,
  }) {
    if (unauthorized) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            spacing: 12,
            children: [
              Text(
                bbCopy(
                  context,
                  'سجّل الدخول لعرض صندوق الرسائل.',
                  'Sign in to view your inbox.',
                ),
                style: bbText(16, colors.text, weight: 700),
                textAlign: TextAlign.center,
              ),
              FilledButton(
                onPressed: _openSignIn,
                child: Text(bbCopy(context, 'تسجيل الدخول', 'Sign in')),
              ),
            ],
          ),
        ),
      );
    }

    if (_controller.loading && entries.isEmpty) {
      return const Center(child: CircularProgressIndicator());
    }

    if (error != null && entries.isEmpty) {
      return RefreshIndicator(
        onRefresh: () => _controller.load(),
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.all(24),
          children: [
            const SizedBox(height: 48),
            Column(
              mainAxisSize: MainAxisSize.min,
              spacing: 12,
              children: [
                Text(
                  bbCopy(
                    context,
                    'تعذّر تحميل صندوق الإشعارات',
                    'Could not load inbox',
                  ),
                  style: bbText(16, colors.text, weight: 700),
                  textAlign: TextAlign.center,
                ),
                FilledButton(
                  onPressed: () => _controller.load(),
                  child: Text(bbCopy(context, 'إعادة المحاولة', 'Retry')),
                ),
              ],
            ),
          ],
        ),
      );
    }

    final markReadErrorId = _controller.markReadErrorId;
    final markReadError = _controller.markReadError;

    return RefreshIndicator(
      onRefresh: () => _controller.load(),
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.fromLTRB(16, 4, 16, 24),
        children: [
          if (_controller.loading && entries.isNotEmpty)
            const Padding(
              padding: EdgeInsets.only(bottom: 8),
              child: LinearProgressIndicator(),
            ),
          if (error != null && entries.isNotEmpty)
            _StatusBanner(
              colors: colors,
              message: bbCopy(
                context,
                'تعذّر تحديث الصندوق. نعرض آخر التحديثات المؤكدة.',
                'Could not refresh inbox. Showing last confirmed updates.',
              ),
              actionLabel: bbCopy(context, 'إعادة المحاولة', 'Retry'),
              onAction: () => _controller.load(),
            ),
          if (markReadError != null && markReadErrorId != null)
            _StatusBanner(
              colors: colors,
              message:
                  const {
                    'not_found',
                    'entry_not_found',
                  }.contains(markReadError.code)
                  ? bbCopy(
                      context,
                      'هذا التحديث لم يعد متاحًا.',
                      'This update is no longer available.',
                    )
                  : bbCopy(
                      context,
                      'تعذّر تحديد التحديث كمقروء. حاول مجددًا.',
                      'Could not mark update as read. Try again.',
                    ),
              actionLabel: bbCopy(context, 'إعادة المحاولة', 'Retry'),
              onAction: () => _controller.markRead(markReadErrorId),
            ),
          if (entries.isEmpty)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 48, horizontal: 12),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                spacing: 8,
                children: [
                  Text(
                    _controller.filter == InboxFilter.unread
                        ? bbCopy(
                            context,
                            'لا توجد تحديثات غير مقروءة',
                            'No unread updates',
                          )
                        : bbCopy(
                            context,
                            'لا توجد تحديثات بعد',
                            'No updates yet',
                          ),
                    style: bbText(17, colors.text, weight: 700),
                    textAlign: TextAlign.center,
                  ),
                  Text(
                    bbCopy(
                      context,
                      'ستظهر هنا تحديثات القبول والرفض والتوصيل والاسترداد.',
                      'Acceptance, decline, delivery, and refund updates will appear here.',
                    ),
                    style: bbText(14, colors.secondary),
                    textAlign: TextAlign.center,
                  ),
                ],
              ),
            )
          else
            for (final entry in entries)
              Padding(
                padding: const EdgeInsets.only(bottom: 12),
                child: _InboxEntryCard(
                  entry: entry,
                  colors: colors,
                  isRtl: isRtl,
                  marking: _controller.isMarking(entry.id),
                  onOpenCase: entry.caseReference == null
                      ? null
                      : () => _openCase(entry.caseReference!),
                  onMarkRead: entry.read
                      ? null
                      : () => _controller.markRead(entry.id),
                  onOpenOrder: entry.orderId == null
                      ? null
                      : () => _openOrder(entry.orderId!),
                ),
              ),
        ],
      ),
    );
  }
}

class _StatusBanner extends StatelessWidget {
  const _StatusBanner({
    required this.colors,
    required this.message,
    required this.actionLabel,
    required this.onAction,
  });

  final BloomColors colors;
  final String message;
  final String actionLabel;
  final VoidCallback onAction;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(bottom: 12),
    child: Card.outlined(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Wrap(
          spacing: 8,
          runSpacing: 8,
          alignment: WrapAlignment.spaceBetween,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            Text(message, style: bbText(13, colors.text, weight: 600)),
            TextButton(onPressed: onAction, child: Text(actionLabel)),
          ],
        ),
      ),
    ),
  );
}

class _InboxEntryCard extends StatelessWidget {
  const _InboxEntryCard({
    required this.entry,
    required this.colors,
    required this.isRtl,
    required this.marking,
    this.onMarkRead,
    this.onOpenCase,
    this.onOpenOrder,
  });

  final InboxEntry entry;
  final BloomColors colors;
  final bool isRtl;
  final bool marking;
  final VoidCallback? onMarkRead;
  final VoidCallback? onOpenCase;
  final VoidCallback? onOpenOrder;

  @override
  Widget build(BuildContext context) {
    final kindTitle = inboxKindLabel(
      entry.kind,
      isRtl,
      orderId: entry.orderId,
      caseReference: entry.caseReference,
    );
    final timestamp = entry.createdAtTime?.toIso8601String() ?? entry.createdAt;

    return Card.outlined(
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          spacing: 8,
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              spacing: 10,
              children: [
                Icon(
                  inboxKindIcon(entry.kind),
                  color: entry.read ? colors.secondary : colors.brandText,
                  size: 22,
                ),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    spacing: 4,
                    children: [
                      Wrap(
                        spacing: 8,
                        runSpacing: 4,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        children: [
                          Text(
                            kindTitle,
                            style: bbText(
                              15,
                              colors.text,
                              weight: entry.read ? 600 : 800,
                            ),
                          ),
                          Chip(
                            visualDensity: VisualDensity.compact,
                            label: Text(
                              entry.read
                                  ? bbCopy(context, 'مقروء', 'Read')
                                  : bbCopy(context, 'غير مقروء', 'Unread'),
                              style: bbText(
                                11,
                                entry.read
                                    ? colors.secondary
                                    : colors.brandText,
                                weight: entry.read ? 600 : 800,
                              ),
                            ),
                          ),
                        ],
                      ),
                      Text(
                        entry.message,
                        style: bbText(14, colors.text, line: 20),
                      ),
                    ],
                  ),
                ),
              ],
            ),
            if (entry.caseReference case final reference?)
              Wrap(
                spacing: 6,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  Text(
                    bbCopy(context, 'رقم الحالة:', 'Case:'),
                    style: bbText(12, colors.secondary, weight: 700),
                  ),
                  Text(
                    reference,
                    textDirection: TextDirection.ltr,
                    style: bbText(12, colors.text, weight: 700),
                  ),
                ],
              ),
            Text(
              timestamp,
              textDirection: TextDirection.ltr,
              style: bbText(12, colors.muted),
            ),
            if (onMarkRead != null || onOpenOrder != null || onOpenCase != null)
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  if (onOpenCase != null)
                    FilledButton.tonal(
                      onPressed: onOpenCase,
                      child: Text(
                        bbCopy(context, 'عرض طلب الدعم', 'View case'),
                      ),
                    ),
                  if (onOpenOrder != null)
                    FilledButton.tonal(
                      onPressed: onOpenOrder,
                      child: Text(bbCopy(context, 'فتح الطلب', 'Open order')),
                    ),
                  if (onMarkRead != null)
                    OutlinedButton(
                      onPressed: marking ? null : onMarkRead,
                      child: Text(
                        marking
                            ? bbCopy(context, 'جارٍ الحفظ…', 'Saving…')
                            : bbCopy(context, 'تحديد كمقروء', 'Mark read'),
                      ),
                    ),
                ],
              ),
          ],
        ),
      ),
    );
  }
}

class OrderLinkFallbackScreen extends StatelessWidget {
  const OrderLinkFallbackScreen({super.key, this.onOrders, this.onInbox});

  final VoidCallback? onOrders;
  final VoidCallback? onInbox;

  @override
  Widget build(BuildContext context) {
    final colors = BloomColors.of(context);
    return Scaffold(
      appBar: AppBar(
        title: Text(bbCopy(context, 'تفاصيل الطلب', 'Order details')),
      ),
      body: SafeArea(
        child: Center(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              spacing: 12,
              children: [
                Text(
                  bbCopy(context, 'الطلب غير موجود', 'Order not found'),
                  style: bbText(16, colors.text, weight: 700),
                  textAlign: TextAlign.center,
                ),
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  alignment: WrapAlignment.center,
                  children: [
                    if (onOrders != null)
                      FilledButton.tonal(
                        onPressed: onOrders,
                        child: Text(
                          bbCopy(context, 'عرض طلباتي', 'View my orders'),
                        ),
                      ),
                    if (onInbox != null)
                      OutlinedButton(
                        onPressed: onInbox,
                        child: Text(
                          bbCopy(context, 'فتح الصندوق', 'Open inbox'),
                        ),
                      ),
                  ],
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
