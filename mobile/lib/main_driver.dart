import 'dart:async';

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import 'design/bloom_design.dart';
import 'features/delivery/driver_history.dart';
import 'features/delivery/position_native.dart'
    if (dart.library.js_interop) 'features/delivery/position_web.dart'
    as device;
import 'features/identity/customer_session.dart';
import 'features/identity/privacy_notice.dart';

AccountData? _activeDestination(AccountData trip) {
  if (trip['status'] != 'picked_up' ||
      trip['order_status'] != 'out_for_delivery') {
    return null;
  }
  return trip['destination'] as AccountData?;
}

Future<bool> _openMap(Uri uri) =>
    launchUrl(uri, mode: LaunchMode.externalApplication);

void main() => runApp(DriverApp(session: CustomerSession(driver: true)));

class DriverApp extends StatefulWidget {
  const DriverApp({super.key, required this.session, this.openMap = _openMap});

  final Future<bool> Function(Uri) openMap;

  final CustomerSession session;

  @override
  State<DriverApp> createState() => _DriverAppState();
}

class _DriverAppState extends State<DriverApp> with WidgetsBindingObserver {
  CustomerSession get session => widget.session;
  final email = TextEditingController();
  final password = TextEditingController();
  Timer? poll;
  Timer? alertPoll;
  bool busy = true;
  bool foreground = true;
  bool retryOnResume = false;
  String? error;
  String? delivered;
  String? historyDate;
  AccountData? shift;
  List<AccountData> alerts = const [];
  Set<String> _seenAlertIds = {};
  bool _alertsLoaded = false;
  bool alertsDelayed = false;
  bool openingAlert = false;
  String? alertNotice;
  String? focusedOfferId;
  int _alertGeneration = 0;
  final Map<String, GlobalKey> _tripKeys = {};
  String? unavailableFor;
  (String, int)? sharing;
  Timer? nextReading;
  int generation = 0;
  bool locating = false;
  bool resumeSharing = false;

  void _clearAlerts() {
    _alertGeneration++;
    alerts = const [];
    _seenAlertIds = {};
    _alertsLoaded = false;
    alertsDelayed = false;
    openingAlert = false;
    alertNotice = null;
    focusedOfferId = null;
  }

  List<AccountData> _dedupeAlerts(List<AccountData> raw) {
    final seen = <String>{};
    final result = <AccountData>[];
    for (final item in raw) {
      final id = item['id'];
      if (id is! String || id.isEmpty || !seen.add(id)) continue;
      result.add(item);
    }
    return result;
  }

  void _dismissAlertForOffer(String offerId) {
    _alertGeneration++;
    alerts = [
      for (final item in alerts)
        if (item['offer_id'] != offerId) item,
    ];
  }

  String _alertLocale() => language == 'ar' ? 'ar' : 'en';

  Future<void> _refreshAlerts({bool refreshOnNew = true}) async {
    if (!mounted || !foreground || session.user == null || shift == null) return;
    final cycle = ++_alertGeneration;
    try {
      final raw = await session.driverAlerts(locale: _alertLocale());
      if (!mounted || cycle != _alertGeneration || !foreground || session.user == null) {
        return;
      }
      final unique = _dedupeAlerts(raw);
      final hadNew =
          _alertsLoaded && unique.any((item) => !_seenAlertIds.contains(item['id']));
      setState(() {
        _seenAlertIds = {for (final item in unique) item['id'] as String};
        _alertsLoaded = true;
        alerts = unique;
        alertsDelayed = false;
      });
      if (hadNew && refreshOnNew && !busy) {
        unawaited(_load(refreshAlertsAfter: false));
      }
    } catch (e) {
      if (!mounted || cycle != _alertGeneration) return;
      if (e is AccountError &&
          (e.code == 'unauthorized' ||
              e.code == 'forbidden' ||
              e.code == 'driver_not_approved')) {
        setState(() {
          _clearAlerts();
          _stopSharing();
          shift = null;
          error = e.code;
        });
      } else {
        setState(() => alertsDelayed = true);
      }
    }
  }

  Future<void> _openAlert(AccountData alert) async {
    if (openingAlert || busy) return;
    final offerId = alert['offer_id'];
    final alertId = alert['id'];
    if (offerId is! String || alertId is! String) return;
    setState(() {
      openingAlert = true;
      alertNotice = null;
    });
    try {
      final result = await session.openDriverAlert(
        offerId,
        locale: _alertLocale(),
      );
      if (!mounted || !foreground || session.user == null) return;
      if (result['actionable'] == true && result['trip'] is AccountData) {
        setState(() {
          focusedOfferId = offerId;
          alertNotice = null;
        });
        await _load(refreshAlertsAfter: false);
        WidgetsBinding.instance.addPostFrameCallback((_) {
          final target = _tripKeys[offerId]?.currentContext;
          if (target != null) {
            Scrollable.ensureVisible(target, duration: const Duration(milliseconds: 200));
          }
        });
      } else {
        _removeStaleOffer(
          offerId,
          label(
            'This offer is no longer available.',
            'لم يعد هذا العرض متاحًا.',
          ),
        );
        await _load(refreshAlertsAfter: false);
      }
    } catch (e) {
      if (!mounted) return;
      if (e is AccountError &&
          (e.code == 'offer_expired' ||
              e.code == 'offer_unavailable' ||
              e.code == 'offer_not_found')) {
        final reason = e.details?['reason'];
        final message = e.code == 'offer_expired'
            ? label(
                'This offer has expired and cannot be accepted.',
                'انتهت صلاحية هذا العرض ولا يمكن قبوله.',
              )
            : (reason == 'released' || reason == 'withdrawn')
            ? label(
                'This offer was reassigned or withdrawn and cannot be acted on.',
                'أُعيد تعيين هذا العرض أو سُحب ولا يمكن تنفيذه.',
              )
            : reason == 'driver_unavailable'
            ? label(
                'Turn availability on to respond to offers.',
                'فعّل حالة التوافر للرد على العروض.',
              )
            : label(
                'This offer is no longer available.',
                'لم يعد هذا العرض متاحًا.',
              );
        _removeStaleOffer(offerId, message);
        await _load(refreshAlertsAfter: false);
      } else if (e is AccountError &&
          (e.code == 'unauthorized' ||
              e.code == 'forbidden' ||
              e.code == 'driver_not_approved')) {
        setState(() {
          _clearAlerts();
          _stopSharing();
          shift = null;
          error = e.code;
        });
      } else {
        setState(() {
          alertsDelayed = true;
          alertNotice = label(
            'Could not open this alert. Tap Refresh to check offers.',
            'تعذر فتح هذا التنبيه. اضغط تحديث للتحقق من العروض.',
          );
        });
      }
    } finally {
      if (mounted) setState(() => openingAlert = false);
    }
  }

  void _removeStaleOffer(String offerId, String message) {
    setState(() {
      _dismissAlertForOffer(offerId);
      if (focusedOfferId == offerId) focusedOfferId = null;
      alertNotice = message;
      if (shift case final data?) {
        shift = {
          ...data,
          'trips': [
            for (final trip in (data['trips'] as List? ?? []).cast<AccountData>())
              if (trip['offer_id'] != offerId) trip,
          ],
        };
      }
    });
  }

  void _stopSharing() {
    generation++;
    nextReading?.cancel();
    if (locating) device.cancel();
    locating = false;
    resumeSharing = false;
    sharing = null;
    unavailableFor = null;
  }

  void _toggleSharing(AccountData trip) {
    final key = (trip['offer_id'] as String, trip['attempt'] as int);
    final start = sharing != key;
    setState(() {
      _stopSharing();
      if (start) sharing = key;
    });
    if (start) _share(generation);
  }

  Future<void> _share(int cycle) async {
    if (cycle != generation) return;
    if (!foreground || shift == null) {
      resumeSharing = true;
      return;
    }
    final (offer, attempt) = sharing!;
    try {
      locating = true;
      final (lat, lng, timestamp) = await device.reading();
      if (cycle != generation) return;
      locating = false;
      if (timestamp == null || !(lat.abs() <= 90 && lng.abs() <= 180)) {
        throw const FormatException();
      }
      final recorded = DateTime.fromMillisecondsSinceEpoch(
        timestamp,
        isUtc: true,
      );
      final age = DateTime.now().difference(recorded);
      if (age.isNegative || age.inSeconds >= 60) throw const FormatException();
      if (!foreground || shift == null) {
        resumeSharing = true;
        return;
      }
      await session.shareDriverLocation(
        offerId: offer,
        attempt: attempt,
        latitude: lat,
        longitude: lng,
        recordedAt: recorded,
      );
      if (cycle == generation) {
        nextReading = Timer(const Duration(seconds: 15), () => _share(cycle));
      }
    } catch (e) {
      if (cycle != generation) return;
      setState(() {
        _stopSharing();
        unavailableFor = offer;
      });
      if (e is AccountError && !busy && session.user != null) _load();
    }
  }

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    session.addListener(_identityChanged);
    _load(beforeRefresh: session.restore);
    poll = Timer.periodic(const Duration(seconds: 30), (_) {
      if (foreground && !busy && session.user != null) _load();
    });
    alertPoll = Timer.periodic(const Duration(seconds: 10), (_) {
      if (foreground && !busy && session.user != null && shift != null) {
        _refreshAlerts();
      }
    });
  }

  @override
  void dispose() {
    poll?.cancel();
    alertPoll?.cancel();
    _stopSharing();
    WidgetsBinding.instance.removeObserver(this);
    session.removeListener(_identityChanged);
    session.dispose();
    email.dispose();
    password.dispose();
    super.dispose();
  }

  void _identityChanged() {
    _stopSharing();
    _clearAlerts();
    setState(() {
      shift = null;
      historyDate = null;
      delivered = null;
    });
    if (!busy && session.user != null) _load();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    // A permission prompt can briefly make the app inactive. Resume only
    // after the backend confirms the same delivery attempt.
    if (state != AppLifecycleState.inactive &&
        state != AppLifecycleState.resumed) {
      _stopSharing();
    }
    setState(() {
      foreground = state == AppLifecycleState.resumed;
      if (!foreground) _clearAlerts();
      shift = null;
    });
    if (foreground && session.user != null) {
      if (busy) {
        retryOnResume = true;
      } else {
        _load();
      }
    }
  }

  Future<void> _load({
    Future<void> Function()? beforeRefresh,
    AccountData? endedTrip,
    bool? available,
    bool refreshAlertsAfter = true,
  }) async {
    bool shouldFetchAlerts = false;
    setState(() {
      busy = true;
      error = null;
      delivered = null;
    });
    try {
      if (beforeRefresh != null) await beforeRefresh();
      if (!mounted || session.user == null) return;
      // The handoff is confirmed even if refreshing the inbox takes longer.
      if (endedTrip != null) {
        final offer = endedTrip['offer_id'];
        if (sharing?.$1 == offer) _stopSharing();
        if (shift case final data?) {
          setState(() {
            shift = {
              ...data,
              'trips': [
                for (final trip in (data['trips'] as List).cast<AccountData>())
                  if (trip['offer_id'] != offer) trip,
              ],
            };
          });
        }
      }
      if (available != null) historyDate = null;
      final data = await session.driverAvailability(
        available: available,
        historyDate: historyDate,
      );
      if (data['available'] is! bool ||
          data['enabled'] is! bool ||
          data['eligible'] is! bool ||
          !{'platform', 'merchant'}.contains(data['mode']) ||
          (data['mode'] == 'merchant' && data['restaurant_name'] is! String)) {
        throw const AccountError('invalid');
      }
      if (mounted && foreground && !retryOnResume && session.user != null) {
        shift = data;
        shouldFetchAlerts = refreshAlertsAfter;
        if (sharing != null) {
          final trips = (data['trips'] as List? ?? []).cast<AccountData>();
          if (!trips.any(
            (trip) =>
                _activeDestination(trip) != null &&
                (trip['offer_id'], trip['attempt']) == sharing,
          )) {
            _stopSharing();
          } else if (resumeSharing) {
            resumeSharing = false;
            _share(generation);
          }
        }
      }
    } catch (e) {
      error = e is AccountError ? e.code : 'offline';
      if (error != 'invalid_pickup_code' && error != 'invalid_delivery_code') {
        _stopSharing();
        _clearAlerts();
        shift = null;
      }
    } finally {
      if (mounted) {
        setState(() => busy = false);
        if (retryOnResume) {
          retryOnResume = false;
          if (session.user != null) _load();
        } else if (shouldFetchAlerts) {
          await _refreshAlerts(refreshOnNew: false);
        }
      }
    }
  }

  void _login() {
    final secret = password.text;
    password.clear();
    _load(beforeRefresh: () => session.login(email.text.trim(), secret));
  }

  String get language =>
      session.user?.language ??
      WidgetsBinding.instance.platformDispatcher.locale.languageCode;

  String label(String en, String ar) => language == 'ar' ? ar : en;

  String get errorMessage => switch (error) {
    'driver_not_approved' || 'forbidden' => label(
      'An approved driver account is required.',
      'يتطلب الدخول حساب سائق معتمد.',
    ),
    'unauthorized' => label(
      'Session ended. Sign in again.',
      'انتهت الجلسة. سجّل الدخول مجددًا.',
    ),
    'invalid_pickup_code' => label(
      'Incorrect pickup code. Check with the kitchen.',
      'رمز الاستلام غير صحيح. تحقّق منه مع المطبخ.',
    ),
    'invalid_delivery_code' => label(
      'Incorrect delivery code. Check with the customer.',
      'رمز التسليم غير صحيح. تحقّق منه مع العميل.',
    ),
    'cash_mismatch' => label(
      'Cash amount changed. Refresh and check with operations.',
      'تغيّر المبلغ النقدي. حدّث وتحقّق مع فريق العمليات.',
    ),
    'throttled' => label(
      'Too many attempts. Try again in a minute.',
      'محاولات كثيرة. حاول مجددًا بعد دقيقة.',
    ),
    'report_conflict' ||
    'delivery_unavailable' ||
    'delivery_conflict' ||
    'pickup_unavailable' ||
    'offer_unavailable' ||
    'offer_not_found' => label(
      'Trip changed. Refresh to see current trips.',
      'تغيّرت الرحلة. حدّث لعرض الرحلات الحالية.',
    ),
    'invalid_credentials' => label(
      'Check your email and password.',
      'تحقق من البريد وكلمة المرور.',
    ),
    _ => label(
      'Could not confirm your status. Try again.',
      'تعذر تأكيد حالتك. حاول مجددًا.',
    ),
  };

  List<Widget> _signInFields() => [
    TextField(
      controller: email,
      textDirection: TextDirection.ltr,
      keyboardType: TextInputType.emailAddress,
      autofillHints: const [AutofillHints.username],
      decoration: InputDecoration(
        labelText: label('Email', 'البريد الإلكتروني'),
      ),
    ),
    TextField(
      controller: password,
      obscureText: true,
      autofillHints: const [AutofillHints.password],
      onSubmitted: (_) => _login(),
      decoration: InputDecoration(labelText: label('Password', 'كلمة المرور')),
    ),
    FilledButton(
      onPressed: _login,
      child: Text(label('Sign in', 'تسجيل الدخول')),
    ),
    const PrivacyNotice(driver: true),
  ];

  List<Widget> _availability(BloomColors colors) {
    final data = shift;
    return [
      if (delivered != null)
        Text(
          label('Delivered · $delivered', 'تم التسليم · $delivered'),
          style: bbText(18, colors.brandText, weight: 700),
        ),
      if (data != null) ...[
        Text(
          data['mode'] == 'platform'
              ? label('Platform fleet', 'أسطول المنصة')
              : label(
                  "Restaurant · ${data['restaurant_name']}",
                  "المطعم · ${data['restaurant_name']}",
                ),
          style: bbText(18, colors.secondary),
        ),
        if (alertsDelayed)
          Text(
            label(
              'Alerts delayed. Tap Refresh to check offers.',
              'تأخرت التنبيهات. اضغط تحديث للتحقق من العروض.',
            ),
            style: bbText(14, colors.secondary),
          ),
        if (alertNotice != null)
          Text(
            alertNotice!,
            style: bbText(14, colors.brandText),
          ),
        for (final alert in alerts)
          Card(
            key: ValueKey('alert-${alert['id']}'),
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(12),
              side: BorderSide(color: colors.brand),
            ),
            child: Padding(
              padding: const EdgeInsets.all(12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                spacing: 6,
                children: [
                  Text(
                    alert['title'] as String? ?? '',
                    style: Theme.of(context).textTheme.titleSmall,
                  ),
                  if (alert['message'] case final String msg when msg.isNotEmpty)
                    Text(msg),
                  OutlinedButton(
                    onPressed: busy || openingAlert
                        ? null
                        : () => _openAlert(alert),
                    child: Text(label('Open offer', 'فتح العرض')),
                  ),
                ],
              ),
            ),
          ),
        for (final trip in (data['trips'] as List? ?? []).cast<AccountData>())
          _TripCard(
            key: _tripKeys.putIfAbsent(
              trip['offer_id'] as String,
              GlobalKey.new,
            ),
            focused: focusedOfferId == trip['offer_id'],
            trip: trip,
            label: label,
            openMap: widget.openMap,
            location: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  label(
                    'Sharing is optional. The customer can see your location during this delivery. Stop sharing at any time.',
                    'مشاركة الموقع اختيارية. يستطيع العميل رؤية موقعك أثناء توصيل هذا الطلب. يمكنك إيقاف المشاركة في أي وقت.',
                  ),
                ),
                OutlinedButton.icon(
                  onPressed: busy ? null : () => _toggleSharing(trip),
                  icon: const Icon(Icons.my_location),
                  label: Text(
                    sharing?.$1 == trip['offer_id']
                        ? label('Stop sharing', 'إيقاف المشاركة')
                        : label('Share location', 'مشاركة الموقع'),
                  ),
                ),
                if (unavailableFor == trip['offer_id'])
                  Semantics(
                    liveRegion: true,
                    child: Text(
                      label(
                        'Location unavailable. Check permissions and GPS.',
                        'الموقع غير متاح. تحقّق من الأذونات وخدمة الموقع.',
                      ),
                    ),
                  ),
              ],
            ),
            confirm: busy
                ? null
                : (code) => _load(
                    beforeRefresh: () =>
                        session.confirmPickup(trip['offer_id'] as String, code),
                  ),
            report: busy || trip['attempt'] is! int
                ? null
                : (reason, details, offered) => _load(
                    endedTrip: trip,
                    beforeRefresh: () => session.reportDelivery(
                      offerId: trip['offer_id'] as String,
                      attempt: trip['attempt'] as int,
                      reason: reason,
                      details: details,
                      cashOffered: offered,
                    ),
                  ),
            deliver: busy
                ? null
                : (code, cash) => _load(
                    endedTrip: trip,
                    beforeRefresh: () async {
                      await session.confirmDelivery(
                        trip['offer_id'] as String,
                        code,
                        cash,
                      );
                      delivered = trip['reference'] as String;
                    },
                  ),
            respond: busy
                ? null
                : (accept) => _load(
                    beforeRefresh: () async {
                      await session.respondToOffer(
                        trip['offer_id'] as String,
                        accept: accept,
                      );
                      _dismissAlertForOffer(trip['offer_id'] as String);
                    },
                  ),
          ),
        SwitchListTile(
          contentPadding: EdgeInsets.zero,
          title: Text(label('Available for offers', 'متاح لتلقي العروض')),
          value: data['available'] as bool,
          onChanged: busy ? null : (value) => _load(available: value),
        ),
        Text(
          data['enabled'] != true
              ? label(
                  'Offers are paused for this fleet.',
                  'عروض هذا الأسطول متوقفة مؤقتًا.',
                )
              : data['eligible'] == true
              ? label('Ready to receive offers', 'جاهز لتلقي العروض')
              : label('Unavailable for offers', 'غير متاح لتلقي العروض'),
        ),
      ],
      OutlinedButton(
        onPressed: busy ? null : () => _load(),
        child: Text(label('Refresh', 'تحديث')),
      ),
      TextButton(
        onPressed: busy ? null : () => _load(beforeRefresh: session.logout),
        child: Text(label('Sign out', 'تسجيل الخروج')),
      ),
      if (data?['history'] case final AccountData history)
        DriverHistory(
          data: history,
          label: label,
          changeDay: busy
              ? null
              : (date) {
                  historyDate = date;
                  _load();
                },
        ),
    ];
  }

  @override
  Widget build(BuildContext context) {
    final user = session.user;
    final dark = user?.theme == 'dark';
    final colors = BloomColors(dark);
    return MaterialApp(
      title: 'BloomBite Driver',
      debugShowCheckedModeBanner: false,
      supportedLocales: const [Locale('ar'), Locale('en')],
      locale: Locale(language == 'ar' ? 'ar' : 'en'),
      localizationsDelegates: GlobalMaterialLocalizations.delegates,
      theme: ThemeData(
        fontFamily: 'Almarai',
        colorScheme: ColorScheme.fromSeed(
          seedColor: colors.brand,
          brightness: dark ? Brightness.dark : Brightness.light,
        ),
        scaffoldBackgroundColor: colors.background,
      ),
      home: Scaffold(
        body: SafeArea(
          child: !foreground || (busy && shift == null)
              ? const Center(child: CircularProgressIndicator())
              : Center(
                  child: SingleChildScrollView(
                    padding: const EdgeInsets.all(24),
                    child: ConstrainedBox(
                      constraints: const BoxConstraints(maxWidth: 420),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        spacing: 16,
                        children: [
                          Text(
                            'BloomBite',
                            style: bbText(24, colors.brandText, weight: 800),
                          ),
                          Text(
                            user == null
                                ? label('Driver sign-in', 'دخول السائق')
                                : label('Availability', 'حالة التوافر'),
                            style: bbText(28, colors.text, weight: 800),
                          ),
                          if (error != null)
                            Text(
                              errorMessage,
                              style: bbText(16, colors.brandText),
                            ),
                          if (user == null)
                            ..._signInFields()
                          else
                            ..._availability(colors),
                        ],
                      ),
                    ),
                  ),
                ),
        ),
      ),
    );
  }
}

typedef _Report = void Function(String reason, String details, String? offered);

class _TripCard extends StatefulWidget {
  const _TripCard({
    super.key,
    required this.trip,
    required this.label,
    required this.respond,
    required this.openMap,
    required this.confirm,
    required this.deliver,
    required this.report,
    required this.location,
    this.focused = false,
  });

  final AccountData trip;
  final bool focused;
  final Widget location;
  final _Report? report;
  final String Function(String, String) label;
  final ValueChanged<bool>? respond;
  final Future<bool> Function(Uri) openMap;
  final ValueChanged<String>? confirm;
  final void Function(String, String?)? deliver;

  @override
  State<_TripCard> createState() => _TripCardState();
}

class _TripCardState extends State<_TripCard> {
  Timer? expiry;
  final code = TextEditingController();

  Future<void> _directions(String destination) async {
    final uri = Uri.https('www.google.com', '/maps/dir/', {
      'api': '1',
      'destination': destination,
    });
    try {
      if (await widget.openMap(uri)) return;
    } catch (_) {
      // A device may have no application registered for HTTPS links.
    }
    if (mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            widget.label(
              'Could not open directions. Check the address.',
              'تعذر فتح الاتجاهات. تحقّق من العنوان.',
            ),
          ),
        ),
      );
    }
  }

  bool expired = false;

  @override
  void initState() {
    super.initState();
    final deadline = DateTime.tryParse(widget.trip['expires_at'] ?? '');
    if (deadline == null || !deadline.isAfter(DateTime.now())) {
      expired = true;
    } else {
      expiry = Timer(deadline.difference(DateTime.now()), () {
        setState(() => expired = true);
      });
    }
  }

  @override
  void dispose() {
    expiry?.cancel();
    code.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final trip = widget.trip;
    final label = widget.label;
    final respond = widget.respond;
    final assigned = trip['status'] == 'assigned';
    final collected = trip['status'] == 'picked_up';
    final ready = trip['order_status'] == 'ready';
    final address = trip['pickup_address'] as String? ?? '';
    final destination = _activeDestination(trip);
    return Card(
      shape: widget.focused
          ? RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(12),
              side: BorderSide(
                color: Theme.of(context).colorScheme.primary,
                width: 2,
              ),
            )
          : null,
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          spacing: 8,
          children: [
            Text(
              "${trip['restaurant']} · ${trip['reference']}",
              style: Theme.of(context).textTheme.titleMedium,
            ),
            if (trip['order_status'] == 'delivery_review')
              Text(
                label(
                  'Report sent. Wait for operations before handing over the order or collecting cash.',
                  'تم إرسال البلاغ. انتظر قرار فريق العمليات قبل تسليم الطلب أو تحصيل النقد.',
                ),
              )
            else if (collected) ...[
              Text(
                label(
                  'Picked up · Out for delivery',
                  'تم الاستلام · في طريق التوصيل',
                ),
              ),
              if (destination != null) ...[
                ..._destination(destination),
                if (trip['attempt'] is int) widget.location,
              ],
              _DeliveryForm(
                key: ValueKey((
                  trip['attempt'],
                  trip['cash_due'],
                  trip['currency'],
                  trip['prepaid'],
                )),
                trip: trip,
                label: label,
                submit: widget.deliver,
                report: widget.report,
              ),
            ] else ...[
              Text(
                ready
                    ? label('Ready for pickup', 'جاهز للاستلام')
                    : label('Not ready yet', 'غير جاهز بعد'),
              ),
              if (assigned) ...[
                Text(label('Assigned to you', 'تم تعيين الرحلة لك')),
                if (address.isNotEmpty) SelectableText(address),
                OutlinedButton.icon(
                  icon: const Icon(Icons.directions_outlined),
                  label: Text(label('Pickup directions', 'اتجاهات الاستلام')),
                  onPressed: widget.confirm == null
                      ? null
                      : () => _directions(
                          address.isEmpty
                              ? trip['restaurant'] as String
                              : address,
                        ),
                ),
                if (ready) ...[
                  TextField(
                    controller: code,
                    textDirection: TextDirection.ltr,
                    keyboardType: TextInputType.number,
                    inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                    maxLength: 6,
                    enabled: widget.confirm != null,
                    onChanged: (_) => setState(() {}),
                    decoration: InputDecoration(
                      labelText: label(
                        'Kitchen pickup code',
                        'رمز الاستلام من المطبخ',
                      ),
                    ),
                  ),
                  FilledButton(
                    onPressed: widget.confirm == null || code.text.length != 6
                        ? null
                        : () => widget.confirm!(code.text),
                    child: Text(label('Confirm pickup', 'تأكيد الاستلام')),
                  ),
                ],
              ] else if (expired)
                Text(label('Offer expired', 'انتهت صلاحية العرض'))
              else ...[
                Text(
                  label('Offer expires at ', 'ينتهي العرض الساعة ') +
                      DateTime.parse(trip['expires_at'])
                          .toLocal()
                          .toString()
                          .substring(11, 19),
                ),
                Wrap(
                  spacing: 12,
                  children: [
                    FilledButton(
                      onPressed: respond == null ? null : () => respond(true),
                      child: Text(label('Accept', 'قبول')),
                    ),
                    OutlinedButton(
                      onPressed: respond == null ? null : () => respond(false),
                      child: Text(label('Decline', 'رفض')),
                    ),
                  ],
                ),
              ],
            ],
          ],
        ),
      ),
    );
  }

  List<Widget> _destination(AccountData destination) {
    final address = destination['address'] as String? ?? '';
    final instructions = destination['instructions'] as String? ?? '';
    final lat = double.tryParse('${destination['latitude']}');
    final lng = double.tryParse('${destination['longitude']}');
    final pin =
        lat != null && lat.abs() <= 90 && lng != null && lng.abs() <= 180
        ? '$lat,$lng'
        : address;
    return [
      if (address.isNotEmpty) Text(address),
      if (instructions.isNotEmpty) Text(instructions),
      if (pin.isNotEmpty)
        OutlinedButton.icon(
          icon: const Icon(Icons.directions_outlined),
          label: Text(widget.label('Delivery directions', 'اتجاهات التوصيل')),
          onPressed: widget.deliver == null ? null : () => _directions(pin),
        ),
    ];
  }
}

class _DeliveryForm extends StatefulWidget {
  const _DeliveryForm({
    super.key,
    required this.trip,
    required this.label,
    required this.submit,
    required this.report,
  });

  final AccountData trip;
  final _Report? report;
  final String Function(String, String) label;
  final void Function(String, String?)? submit;

  @override
  State<_DeliveryForm> createState() => _DeliveryFormState();
}

class _DeliveryFormState extends State<_DeliveryForm> {
  String code = '';
  String cash = '';
  bool reporting = false;

  @override
  Widget build(BuildContext context) {
    final label = widget.label;
    final prepaid = widget.trip['prepaid'] == true;
    final due = widget.trip['cash_due'];
    final currency = widget.trip['currency'];
    if (!prepaid && (due is! String || currency is! String)) {
      return Text(
        label(
          'Payment details unavailable. Refresh before delivery.',
          'تفاصيل الدفع غير متوفرة. حدّث قبل التسليم.',
        ),
      );
    }
    if (reporting) {
      return _ReportForm(
        label: label,
        submit: widget.report,
        due: due as String?,
        currency: currency as String?,
        back: () => setState(() => reporting = false),
      );
    }
    final amount = _cashAmount(cash);
    final matches = prepaid || amount == due;
    final submit = widget.submit;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: 8,
      children: [
        if (prepaid)
          Text(
            label(
              'Prepaid · Do not collect cash',
              'مدفوع مسبقًا · لا تحصّل نقدًا',
            ),
            style: Theme.of(context).textTheme.titleMedium,
          )
        else ...[
          Text(
            label(
              'Cash due · $due $currency',
              'المطلوب نقدًا · $due $currency',
            ),
            style: Theme.of(context).textTheme.titleMedium,
          ),
          TextField(
            enabled: submit != null,
            textDirection: TextDirection.ltr,
            keyboardType: const TextInputType.numberWithOptions(decimal: true),
            decoration: InputDecoration(
              labelText: label('Cash collected', 'النقد المحصّل'),
              suffixText: currency as String,
              errorText: cash.isEmpty || matches
                  ? null
                  : label(
                      'Collect the exact amount or contact operations.',
                      'حصّل المبلغ المحدد أو اتصل بفريق العمليات.',
                    ),
              errorMaxLines: 2,
            ),
            onChanged: (value) => setState(() => cash = value),
          ),
        ],
        TextField(
          enabled: submit != null,
          textDirection: TextDirection.ltr,
          keyboardType: TextInputType.number,
          inputFormatters: [FilteringTextInputFormatter.digitsOnly],
          maxLength: 6,
          decoration: InputDecoration(
            labelText: label('Customer delivery code', 'رمز التسليم من العميل'),
          ),
          onChanged: (value) => setState(() => code = value),
        ),
        FilledButton(
          onPressed: submit == null || code.length != 6 || !matches
              ? null
              : () => submit(code, prepaid ? null : amount),
          child: Text(label('Confirm delivery', 'تأكيد التسليم')),
        ),
        if (widget.trip['attempt'] is int)
          OutlinedButton(
            onPressed: widget.report == null
                ? null
                : () => setState(() {
                    code = cash = '';
                    reporting = true;
                  }),
            child: Text(label('Report a problem', 'الإبلاغ عن مشكلة')),
          ),
      ],
    );
  }
}

// Compare decimal strings at cent precision without rounding a driver's input.
String? _cashAmount(String cash) {
  final match = RegExp(r'^([0-9]{1,8})(?:\.([0-9]{1,2}))?$').firstMatch(cash);
  if (match == null) return null;
  return "${int.parse(match[1]!)}.${(match[2] ?? '').padRight(2, '0')}";
}

class _ReportForm extends StatefulWidget {
  const _ReportForm({
    required this.label,
    required this.submit,
    required this.due,
    required this.currency,
    required this.back,
  });

  final String Function(String, String) label;
  final _Report? submit;
  final String? due;
  final String? currency;
  final VoidCallback back;

  @override
  State<_ReportForm> createState() => _ReportFormState();
}

class _ReportFormState extends State<_ReportForm> {
  String? reason;
  String details = '';
  String cash = '';

  @override
  Widget build(BuildContext context) {
    final label = widget.label;
    final choices = {
      'unreachable': label('Unreachable destination', 'تعذر الوصول للوجهة'),
      'failed_handoff': label('Failed handoff', 'تعذر التسليم'),
      if (widget.due != null)
        'cash_discrepancy': label('Cash discrepancy', 'اختلاف المبلغ النقدي'),
    };
    final dispute = reason == 'cash_discrepancy';
    final offered = dispute ? _cashAmount(cash) : null;
    final invalidCash = dispute && (offered == null || offered == widget.due);
    final enabled = widget.submit != null;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: 8,
      children: [
        Text(
          label(
            'Reporting pauses delivery until operations reviews the problem.',
            'يتوقف التسليم لحين مراجعة فريق العمليات للبلاغ.',
          ),
        ),
        Wrap(
          spacing: 8,
          children: [
            for (final choice in choices.entries)
              ChoiceChip(
                label: Text(choice.value),
                selected: reason == choice.key,
                onSelected: !enabled
                    ? null
                    : (selected) => setState(() {
                        if (!selected) return;
                        reason = choice.key;
                        cash = '';
                      }),
              ),
          ],
        ),
        if (dispute) ...[
          Text(
            label(
              'Cash due · ${widget.due} ${widget.currency}',
              'المطلوب نقدًا · ${widget.due} ${widget.currency}',
            ),
          ),
          TextField(
            enabled: enabled,
            textDirection: TextDirection.ltr,
            keyboardType: const TextInputType.numberWithOptions(decimal: true),
            decoration: InputDecoration(
              labelText: label('Cash offered', 'المبلغ المعروض'),
              suffixText: widget.currency,
              errorText: cash.isNotEmpty && invalidCash
                  ? label('Enter a different amount', 'أدخل مبلغًا مختلفًا')
                  : null,
            ),
            onChanged: (value) => setState(() => cash = value),
          ),
        ],
        TextField(
          key: const ValueKey('report-details'),
          enabled: enabled,
          minLines: 2,
          maxLines: 4,
          maxLength: 500,
          decoration: InputDecoration(
            labelText: label('What happened?', 'ماذا حدث؟'),
            helperText: label(
              'Leave out codes and personal details.',
              'لا تذكر الرموز أو البيانات الشخصية.',
            ),
            helperMaxLines: 2,
          ),
          onChanged: (value) => setState(() => details = value.trim()),
        ),
        FilledButton(
          onPressed:
              !enabled || reason == null || details.isEmpty || invalidCash
              ? null
              : () => widget.submit!(reason!, details, offered),
          child: Text(label('Send report', 'إرسال البلاغ')),
        ),
        TextButton(
          onPressed: enabled ? widget.back : null,
          child: Text(label('Back to delivery', 'العودة للتسليم')),
        ),
      ],
    );
  }
}
