import 'package:file_picker/file_picker.dart';
import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;
import 'package:material_ui/material_ui.dart';

import '../delivery/destination_screen.dart';
import '../account/saved_methods_screen.dart';
import 'customer_session.dart';
import 'privacy_notice.dart';

enum _Step {
  login,
  register,
  verify,
  recover,
  reset,
  profile,
  email,
  confirmEmail,
  close,
}

class CustomerScreen extends StatefulWidget {
  const CustomerScreen({
    super.key,
    required this.session,
    this.destination,
    this.favoritesPage,
    this.inboxPage,
    this.onAuthenticated,
  });
  final CustomerSession session;
  final WidgetBuilder? destination;
  final WidgetBuilder? favoritesPage;
  final WidgetBuilder? inboxPage;
  final VoidCallback? onAuthenticated;

  @override
  State<CustomerScreen> createState() => _CustomerScreenState();
}

class _CustomerScreenState extends State<CustomerScreen> {
  CustomerSession get session => widget.session;
  late _Step step = session.user == null ? _Step.login : _Step.profile;
  final email = TextEditingController();
  final password = TextEditingController();
  final code = TextEditingController();
  final name = TextEditingController();
  final phone = TextEditingController();
  bool busy = false;
  bool checking = true;
  String? message;
  Future<Uint8List>? photo;
  String savedName = '';
  String savedPhone = '';

  String label(String en, String ar) =>
      Localizations.localeOf(context).languageCode == 'en' ? en : ar;

  @override
  void initState() {
    super.initState();
    session.addListener(refresh);
    session.restore().then((_) {
      if (!mounted) return;
      setState(() {
        checking = false;
        step = session.user == null ? _Step.login : _Step.profile;
        loadProfile();
      });
    });
  }

  void refresh() {
    if (checking || busy) return;
    if (session.user == null) {
      if (widget.destination != null && step != _Step.login) {
        setState(() {
          step = _Step.login;
          message = null;
        });
      }
      return;
    }
    if (step != _Step.profile) return;
    setState(() => loadProfile(preserveEdits: true));
  }

  void loadProfile({bool preserveEdits = false}) {
    final user = session.user;
    final keepName = preserveEdits && name.text != savedName;
    final keepPhone = preserveEdits && phone.text != savedPhone;
    savedName = user?.name ?? '';
    savedPhone = user?.phone ?? '';
    if (!keepName) name.text = savedName;
    if (!keepPhone) phone.text = savedPhone;
    photo =
        session.hasCustomerAccess &&
            widget.destination == null &&
            user?.hasPhoto == true
        ? session.photo()
        : null;
  }

  @override
  void dispose() {
    session.removeListener(refresh);
    for (final field in [email, password, code, name, phone]) {
      field.dispose();
    }
    super.dispose();
  }

  void go(_Step next, {String? notice}) {
    if (!mounted) return;
    if (next != _Step.verify) password.clear();
    if (next == _Step.email) email.clear();
    code.clear();
    setState(() {
      step = next;
      message = notice;
      if (next == _Step.profile) loadProfile();
    });
  }

  Future<void> run(Future<void> Function() action) async {
    if (busy) return;
    setState(() {
      message = null;
      busy = true;
    });
    try {
      await action();
    } catch (error) {
      if (!mounted) return;
      message = switch (error is AccountError ? error.code : '') {
        'expired' => label(
          'Code expired. Request a new code.',
          'انتهت صلاحية الرمز. اطلب رمزًا جديدًا.',
        ),
        'throttled' => label(
          'Too many attempts. Try again later.',
          'محاولات كثيرة. حاول لاحقًا.',
        ),
        'invalid_credentials' || 'invalid_password' => label(
          'Check your email and password.',
          'تحقق من البريد وكلمة المرور.',
        ),
        'invalid_photo' || 'too_large' => label(
          'Use JPEG, PNG or WebP up to 5 MB and 12 MP.',
          'اختر صورة JPEG أو PNG أو WebP حتى ٥ ميغابايت و١٢ ميغابكسل.',
        ),
        'invalid_phone' => label(
          'Enter a valid phone number.',
          'أدخل رقم هاتف صحيحًا.',
        ),
        'last_owner' => label(
          'Assign another restaurant owner before closing your account.',
          'عيّن مالكًا آخر للمطعم قبل إغلاق حسابك.',
        ),
        'invalid' || 'invalid_code' => label(
          'Check the details and code, then retry.',
          'تحقق من البيانات والرمز وحاول مجددًا.',
        ),
        _ => label(
          'Could not complete this request. Check your details and retry.',
          'تعذّر إتمام الطلب. تحقق من بياناتك وحاول مجددًا.',
        ),
      };
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> submit() async {
    final address = email.text.trim();
    final secret = password.text;
    final fields = {'email': address};
    final otp = code.text.trim();
    switch (step) {
      case _Step.login:
        await session.login(address, secret);
        if (mounted &&
            session.hasCustomerAccess &&
            widget.onAuthenticated != null) {
          widget.onAuthenticated!();
          return;
        }
        go(_Step.profile);
      case _Step.register:
        await session.challenge('register', {...fields, 'password': secret});
        go(_Step.verify);
      case _Step.verify:
        await session.challenge('verify', {
          ...fields,
          'code': otp,
          'password': secret,
        });
        go(_Step.login);
      case _Step.recover:
        await session.challenge('recover', fields);
        go(_Step.reset);
      case _Step.reset:
        await session.challenge('reset', {
          ...fields,
          'code': otp,
          'password': secret,
        });
        go(_Step.login);
      case _Step.profile:
        await session.save({
          'name': name.text.trim(),
          'phone': phone.text.trim(),
        });
        if (mounted) go(_Step.profile, notice: label('Saved', 'تم الحفظ'));
      case _Step.email:
        await session.changeEmail(address, secret);
        go(_Step.confirmEmail);
      case _Step.confirmEmail:
        await session.verifyEmail(address, otp);
        go(_Step.profile);
      case _Step.close:
        await session.close(secret);
    }
  }

  Future<void> pickPhoto() async {
    final result = await FilePicker.platform.pickFiles(
      type: FileType.custom,
      allowedExtensions: ['png', 'jpg', 'jpeg', 'webp'],
      withData: true,
    );
    if (!mounted || result == null) return;
    final file = result.files.single;
    final bytes = file.bytes;
    if (bytes == null || bytes.length > 5 * 1024 * 1024) {
      throw const AccountError('too_large');
    }
    final ext = file.extension?.toLowerCase();
    final mime = ext == 'jpg' ? 'jpeg' : ext;
    await session.save(
      {},
      photo: http.MultipartFile.fromBytes(
        'photo',
        bytes,
        filename: 'photo.$ext',
        contentType: http.MediaType('image', mime ?? ''),
      ),
    );
    if (mounted) photo = session.photo();
  }

  Widget field(
    TextEditingController control,
    String title, {
    TextInputType? keyboard,
  }) {
    final secret = control == password;
    return Padding(
      padding: const EdgeInsets.only(bottom: 16),
      child: TextField(
        enabled: !busy,
        controller: control,
        obscureText: secret,
        autocorrect: false,
        enableSuggestions: false,
        textDirection: control == name ? null : TextDirection.ltr,
        keyboardType: keyboard,
        decoration: InputDecoration(
          labelText: title,
          border: const OutlineInputBorder(),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    if (checking) {
      return const Scaffold(body: Center(child: CircularProgressIndicator()));
    }
    final user = session.user;
    if (user != null && !session.hasCustomerAccess) {
      return Scaffold(
        appBar: AppBar(title: Text(label('Account', 'حسابي'))),
        body: Center(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                label(
                  'Choose a customer account to continue.',
                  'اختر حساب عميل للمتابعة.',
                ),
              ),
              if (message != null) Text(message!),
              OutlinedButton(
                onPressed: busy ? null : () => run(session.logout),
                child: Text(label('Sign out', 'تسجيل الخروج')),
              ),
            ],
          ),
        ),
      );
    }
    if (user != null && widget.destination != null) {
      return widget.destination!(context);
    }
    final title = switch (step) {
      _Step.login => label('Sign in', 'تسجيل الدخول'),
      _Step.register => label('Create account', 'إنشاء حساب'),
      _Step.recover => label('Send reset code', 'إرسال رمز الاستعادة'),
      _Step.verify ||
      _Step.confirmEmail => label('Verify email', 'تأكيد البريد'),
      _Step.reset => label('Reset password', 'تعيين كلمة المرور'),
      _Step.profile => label('Save profile', 'حفظ الملف'),
      _Step.email => label('Change email', 'تغيير البريد'),
      _Step.close => label('Confirm closure', 'تأكيد الإغلاق'),
    };
    final profile = step == _Step.profile && user != null;
    final challenge = [
      _Step.verify,
      _Step.reset,
      _Step.confirmEmail,
    ].contains(step);
    final address = label('Email', 'البريد الإلكتروني');
    final cancel = label('Cancel', 'إلغاء');
    Widget link(String title, VoidCallback action) =>
        TextButton(onPressed: busy ? null : action, child: Text(title));
    return Scaffold(
      appBar: AppBar(title: Text(label('Account', 'حسابي'))),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(24),
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 440),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  if (profile) ...[
                    if (photo != null)
                      FutureBuilder<Uint8List>(
                        future: photo,
                        builder: (context, snapshot) => snapshot.hasData
                            ? Center(
                                child: ClipOval(
                                  child: Image.memory(
                                    snapshot.requireData,
                                    width: 96,
                                    height: 96,
                                    fit: BoxFit.cover,
                                  ),
                                ),
                              )
                            : const SizedBox.shrink(),
                      ),
                    Text(
                      user.email,
                      textAlign: TextAlign.center,
                      textDirection: TextDirection.ltr,
                      style: Theme.of(context).textTheme.titleMedium,
                    ),
                    link(
                      label('Choose photo', 'اختيار صورة'),
                      () => run(pickPhoto),
                    ),
                    field(name, label('Name', 'الاسم')),
                    field(
                      phone,
                      label('Phone', 'الهاتف'),
                      keyboard: TextInputType.phone,
                    ),
                  ] else if (step == _Step.close)
                    Text(
                      label(
                        'Closing your account signs you out of all workspaces and blocks future access. It does not cancel or refund outstanding orders. Your email remains reserved. There is no automatic deletion schedule. After review, we may remove profile details and saved addresses. Order, support, financial and audit records remain on file. Confirm with your password.',
                        'سيؤدي الإغلاق إلى تسجيل خروجك من جميع مساحات العمل ومنع الدخول مجددًا. لن تُلغى الطلبات المعلّقة أو تُردّ مبالغها تلقائيًا. سيبقى بريدك محجوزًا. لا يوجد جدول حذف تلقائي. بعد المراجعة، قد نحذف بيانات الملف والعناوين المحفوظة. نحتفظ بسجلات الطلبات والدعم والمالية والتدقيق. أكّد بكلمة المرور.',
                      ),
                    ),
                  if (!profile && step != _Step.close && !challenge)
                    field(
                      email,
                      step == _Step.email
                          ? label('New email', 'البريد الجديد')
                          : address,
                      keyboard: TextInputType.emailAddress,
                    ),
                  if (challenge) ...[
                    Text(
                      label(
                        'Enter the code sent to ${email.text}',
                        'أدخل الرمز المرسل إلى ${email.text}',
                      ),
                    ),
                    field(
                      code,
                      label('Code', 'الرمز'),
                      keyboard: TextInputType.number,
                    ),
                  ],
                  if ([
                    _Step.login,
                    _Step.register,
                    _Step.email,
                    _Step.close,
                    _Step.reset,
                    _Step.verify,
                  ].contains(step))
                    field(
                      password,
                      step == _Step.reset
                          ? label('New password', 'كلمة مرور جديدة')
                          : label('Password', 'كلمة المرور'),
                    ),
                  if (message != null)
                    Semantics(liveRegion: true, child: Text(message!)),
                  if (busy) const LinearProgressIndicator(),
                  FilledButton(
                    onPressed: busy ? null : () => run(submit),
                    child: Text(title),
                  ),
                  if (profile)
                    link(label('Payment methods', 'طرق الدفع'), () {
                      Navigator.of(context).push(
                        MaterialPageRoute<void>(
                          builder: (_) => SavedMethodsScreen(session: session),
                        ),
                      );
                    }),
                  if (profile && widget.favoritesPage != null)
                    link(label('Favorites', 'المفضلة'), () {
                      Navigator.of(context).push(
                        MaterialPageRoute<void>(builder: widget.favoritesPage!),
                      );
                    }),
                  if (profile && widget.inboxPage != null)
                    link(label('Inbox', 'صندوق الإشعارات'), () {
                      Navigator.of(context).push(
                        MaterialPageRoute<void>(builder: widget.inboxPage!),
                      );
                    }),
                  if (step == _Step.login || profile)
                    link(label('Delivery address', 'عنوان التوصيل'), () {
                      Navigator.of(context).push(
                        MaterialPageRoute<void>(
                          builder: (_) => DestinationScreen(session: session),
                        ),
                      );
                    }),
                  if (step == _Step.login) ...[
                    link(
                      label('Forgot password?', 'نسيت كلمة المرور؟'),
                      () => go(_Step.recover),
                    ),
                    link(
                      label('Create account', 'إنشاء حساب'),
                      () => go(_Step.register),
                    ),
                  ] else if (profile) ...[
                    SwitchListTile(
                      title: const Text('English'),
                      value: user.language == 'en',
                      onChanged: busy
                          ? null
                          : (v) => run(
                              () => session.save({'language': v ? 'en' : 'ar'}),
                            ),
                    ),
                    SwitchListTile(
                      title: Text(label('Dark mode', 'الوضع الداكن')),
                      value: user.theme == 'dark',
                      onChanged: busy
                          ? null
                          : (v) => run(
                              () =>
                                  session.save({'theme': v ? 'dark' : 'light'}),
                            ),
                    ),
                    link(
                      label('Change email', 'تغيير البريد'),
                      () => go(_Step.email),
                    ),
                    OutlinedButton(
                      onPressed: busy ? null : () => run(session.logout),
                      child: Text(label('Sign out', 'تسجيل الخروج')),
                    ),
                    link(
                      label('Request account closure', 'طلب إغلاق الحساب'),
                      () => go(_Step.close),
                    ),
                  ] else ...[
                    if (step == _Step.verify || step == _Step.reset)
                      link(
                        label('Resend code', 'إعادة إرسال الرمز'),
                        () => run(() async {
                          await session.challenge(
                            step == _Step.verify ? 'resend' : 'recover',
                            {'email': email.text.trim()},
                          );
                          if (mounted) {
                            go(
                              step,
                              notice: label(
                                'Check your email.',
                                'تحقق من بريدك.',
                              ),
                            );
                          }
                        }),
                      ),
                    link(
                      cancel,
                      () => go(user == null ? _Step.login : _Step.profile),
                    ),
                  ],
                  if (step == _Step.login ||
                      step == _Step.register ||
                      profile ||
                      step == _Step.close)
                    const PrivacyNotice(),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
