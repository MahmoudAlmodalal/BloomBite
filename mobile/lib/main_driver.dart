import 'dart:async';

import 'package:material_ui/material_ui.dart';

import 'design/bloom_design.dart';
import 'features/identity/customer_session.dart';

void main() => runApp(DriverApp(session: CustomerSession(driver: true)));

class DriverApp extends StatefulWidget {
  const DriverApp({super.key, required this.session});

  final CustomerSession session;

  @override
  State<DriverApp> createState() => _DriverAppState();
}

class _DriverAppState extends State<DriverApp> with WidgetsBindingObserver {
  CustomerSession get session => widget.session;
  final email = TextEditingController();
  final password = TextEditingController();
  Timer? poll;
  bool busy = true;
  bool foreground = true;
  bool retryOnResume = false;
  String? error;
  AccountData? shift;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    session.addListener(_identityChanged);
    _load(beforeRefresh: session.restore);
    poll = Timer.periodic(const Duration(seconds: 30), (_) {
      if (foreground && !busy && session.user != null) _load();
    });
  }

  @override
  void dispose() {
    poll?.cancel();
    WidgetsBinding.instance.removeObserver(this);
    session.removeListener(_identityChanged);
    session.dispose();
    email.dispose();
    password.dispose();
    super.dispose();
  }

  void _identityChanged() {
    setState(() => shift = null);
    if (!busy && session.user != null) _load();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    setState(() {
      foreground = state == AppLifecycleState.resumed;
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
    bool? available,
  }) async {
    setState(() {
      busy = true;
      error = null;
    });
    try {
      if (beforeRefresh != null) await beforeRefresh();
      if (!mounted || session.user == null) return;
      final data = await session.driverAvailability(available: available);
      if (data['available'] is! bool ||
          data['enabled'] is! bool ||
          data['eligible'] is! bool ||
          !{'platform', 'merchant'}.contains(data['mode']) ||
          (data['mode'] == 'merchant' && data['restaurant_name'] is! String)) {
        throw const AccountError('invalid');
      }
      if (mounted && foreground && !retryOnResume && session.user != null) {
        shift = data;
      }
    } catch (e) {
      shift = null;
      error = e is AccountError ? e.code : 'offline';
    } finally {
      if (mounted) {
        setState(() => busy = false);
        if (retryOnResume) {
          retryOnResume = false;
          if (session.user != null) _load();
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
    'offer_unavailable' || 'offer_not_found' => label(
      'Offer no longer available. Refresh to see current trips.',
      'لم يعد العرض متاحًا. حدّث لعرض الرحلات الحالية.',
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
  ];

  List<Widget> _availability(BloomColors colors) {
    final data = shift;
    return [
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
        for (final trip in (data['trips'] as List? ?? []).cast<AccountData>())
          _TripCard(
            key: ValueKey(trip['offer_id']),
            trip: trip,
            label: label,
            respond: busy
                ? null
                : (accept) => _load(
                    beforeRefresh: () => session.respondToOffer(
                      trip['offer_id'] as String,
                      accept: accept,
                    ),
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

class _TripCard extends StatefulWidget {
  const _TripCard({
    super.key,
    required this.trip,
    required this.label,
    required this.respond,
  });

  final AccountData trip;
  final String Function(String, String) label;
  final ValueChanged<bool>? respond;

  @override
  State<_TripCard> createState() => _TripCardState();
}

class _TripCardState extends State<_TripCard> {
  Timer? expiry;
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
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final trip = widget.trip;
    final label = widget.label;
    final respond = widget.respond;
    final assigned = trip['status'] == 'assigned';
    return Card(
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
            Text(
              trip['order_status'] == 'ready'
                  ? label('Ready for pickup', 'جاهز للاستلام')
                  : label('Not ready yet', 'غير جاهز بعد'),
            ),
            if (assigned)
              Text(label('Assigned to you', 'تم تعيين الرحلة لك'))
            else if (expired)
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
        ),
      ),
    );
  }
}
