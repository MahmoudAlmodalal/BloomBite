import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../../design/bloom_page.dart';
import '../discovery/offline_screen.dart';
import 'home_loading.dart';
import 'onboarding.dart';

/// The source's signed-out pages are previews, never credential-entry forms.
enum DemoAuthScene {
  signIn(
    223,
    243,
    291,
    42,
    575,
    'يا هلا برجعتك!',
    'Welcome back!',
    'سجّل دخولك للمتابعة إلى حسابك.',
    'Sign in to continue to your account.',
    'تسجيل الدخول',
    'Sign in',
  ),
  register(
    192,
    208,
    252,
    40,
    592,
    'حساب جديد، أكل أطيب!',
    'New account, tastier food!',
    'أنشئ حسابك خلال دقيقة واطلب أكلك المفضل.',
    'Create your account in a minute and order your favorite food.',
    'إنشاء حساب',
    'Create account',
  ),
  forgot(
    349,
    384,
    433,
    40,
    693,
    'نسيت كلمة المرور؟',
    'Forgot password?',
    'ولا يهمك! اختار طريقة الاستعادة وبنبعتلك رمز تحقق.',
    "No worries! Choose a recovery method and we'll send you a verification code.",
    'إرسال رمز التحقق',
    'Send verification code',
  ),
  otp(
    371,
    415,
    471,
    20,
    691,
    'أدخل رمز التحقق',
    'Enter verification code',
    'أرسلنا رمز من ٤ أرقام إلى بريدك \u2066name@example.com\u2069',
    'We sent a 4-digit code to name@example.com',
    'تحقّق',
    'Verify',
  ),
  newPassword(
    323,
    357,
    416,
    20,
    685,
    'كلمة مرور جديدة',
    'New password',
    'اختار كلمة مرور قوية ما استخدمتها قبل.',
    "Choose a strong password you haven't used before.",
    'حفظ كلمة المرور',
    'Save password',
  );

  const DemoAuthScene(
    this.panelY,
    this.titleY,
    this.subY,
    this.subHeight,
    this.actionY,
    this.arTitle,
    this.enTitle,
    this.arSub,
    this.enSub,
    this.arAction,
    this.enAction,
  );
  final double panelY, titleY, subY, subHeight, actionY;
  final String arTitle, enTitle, arSub, enSub, arAction, enAction;
}

class DemoAuthScreen extends StatefulWidget {
  const DemoAuthScreen({
    super.key,
    required this.scene,
    this.preview = true,
    this.arabicLightAuthLoading,
    this.recoveryOrigin,
    this.registerHasPrevious = false,
    this.recoveryOriginIsSignIn = false,
    this.recoveryHasPrevious = false,
  });
  final DemoAuthScene scene;
  final bool preview;
  final WidgetBuilder? arabicLightAuthLoading;
  final Route<void>? recoveryOrigin;
  final bool recoveryHasPrevious, recoveryOriginIsSignIn, registerHasPrevious;

  @override
  State<DemoAuthScreen> createState() => _DemoAuthScreenState();
}

class _DemoAuthScreenState extends State<DemoAuthScreen> {
  bool _phoneMethod = false;

  WidgetBuilder _page(DemoAuthScene scene, {bool recoveryStep = false}) {
    final origin = recoveryStep
        ? widget.recoveryOrigin ?? ModalRoute.of<void>(context)
        : null;
    final originIsSignIn = widget.recoveryOrigin == null
        ? widget.scene == DemoAuthScene.signIn
        : widget.recoveryOriginIsSignIn;
    return (_) => DemoAuthScreen(
      scene: scene,
      preview: widget.preview,
      arabicLightAuthLoading: widget.arabicLightAuthLoading,
      recoveryOrigin: origin,
      registerHasPrevious:
          widget.scene == DemoAuthScene.signIn &&
          scene == DemoAuthScene.register,
      recoveryOriginIsSignIn: recoveryStep && originIsSignIn,
      recoveryHasPrevious: recoveryStep,
    );
  }

  @override
  Widget build(BuildContext context) {
    final scene = widget.scene;
    final p = BloomColors.of(context);
    final ar = Directionality.of(context) == TextDirection.rtl;
    final arLight = ar && !p.dark;
    final withProviders =
        scene == DemoAuthScene.signIn || scene == DemoAuthScene.register;
    final register = scene == DemoAuthScene.register;
    final subtitleY = switch (scene) {
      DemoAuthScene.register when !p.dark => 242.0,
      DemoAuthScene.forgot when p.dark => 433.0 + (ar ? 10 : 0),
      _ => scene.subY,
    };
    final panelStrip = p.dark && !ar
        ? switch (scene) {
            DemoAuthScene.signIn => 39.0,
            DemoAuthScene.register => 70.0,
            DemoAuthScene.otp => 74.0,
            _ => null,
          }
        : null;
    final arLightSignIn = arLight && scene == DemoAuthScene.signIn;
    final arLightRegister = arLight && register;
    final arLightWithProviders = arLightSignIn || arLightRegister;
    final arLightRecovery = arLight && !withProviders;
    final heroHeight = arLightWithProviders || arLightRecovery
        ? 557.0
        : withProviders
        ? 316.0
        : scene == DemoAuthScene.forgot
        ? 380.0
        : 401.0;
    final heroY = arLightWithProviders
        ? -17.0
        : arLightRecovery
        ? (scene == DemoAuthScene.forgot ? 0.0 : -8.0)
        : withProviders
        ? -18.0
        : scene == DemoAuthScene.otp && ar
        ? -1.0
        : 0.0;
    final enDark = p.dark && !ar;
    final localAction = switch (scene) {
      // English Light Sign in and Create account open the source Loading
      // board (357:1529), whose tap opens the English Light Offline fixture.
      DemoAuthScene.signIn ||
      DemoAuthScene.register => (_) => WelcomeHomeLoading(
        preview: widget.preview,
        offlinePage: (_) => OfflineScreen(preview: widget.preview),
      ),
      DemoAuthScene.forgot => _page(
        DemoAuthScene.otp,
        recoveryStep: arLightRecovery,
      ),
      DemoAuthScene.otp => _page(
        DemoAuthScene.newPassword,
        recoveryStep: arLightRecovery,
      ),
      DemoAuthScene.newPassword => _page(DemoAuthScene.signIn),
    };
    // The captured Dark boards (369:140, 369:270 and the Dark recovery
    // frames) have no active controls, so English Dark stays read-only.
    final primaryPage = arLightWithProviders
        ? widget.arabicLightAuthLoading
        : enDark
        ? null
        : !ar || arLightRecovery
        ? localAction
        : null;
    void finishRecovery() {
      final nav = Navigator.of(context);
      final origin = widget.recoveryOrigin;
      if (origin != null && origin.isActive) {
        nav.popUntil((route) => identical(route, origin));
        if (widget.recoveryOriginIsSignIn) return;
      }
      nav.pushReplacement(
        MaterialPageRoute<void>(builder: _page(DemoAuthScene.signIn)),
      );
    }

    final arBack = switch (scene) {
      DemoAuthScene.register || DemoAuthScene.forgot => DemoAuthScene.signIn,
      DemoAuthScene.otp => DemoAuthScene.forgot,
      DemoAuthScene.newPassword => DemoAuthScene.otp,
      _ => null,
    };
    final email = bbCopy(context, 'البريد الإلكتروني', 'Email');
    final password = bbCopy(context, 'كلمة المرور', 'Password');
    Widget emailAt(double y) => _AuthField(
      top: y,
      title: email,
      glyph: 'mail',
      placeholder: 'name@example.com',
      ltr: true,
    );
    Widget passwordAt(double y, String title, {bool newPass = false}) =>
        _AuthField(
          top: y,
          title: title,
          glyph: 'lock',
          placeholder: newPass ? '••••••••••' : '********************',
          eye: true,
          eyeTopOffset: arLightSignIn ? -24 : 0,
        );
    void open(DemoAuthScene screen) => showBloomPage(context, _page(screen));
    return WelcomeFrame(
      desktopHero: true,
      color: p.background,
      child: Semantics(
        label: bbCopy(
          context,
          'شاشة عرض تجريبية. لا يتم تسجيل الدخول أو إرسال بيانات أو رموز تحقق.',
          'Local demo. No sign-in, account changes, messages, or verification codes are sent.',
        ),
        explicitChildNodes: true,
        child: Stack(
          children: [
            Positioned(
              top:
                  enDark &&
                      (withProviders ||
                          scene == DemoAuthScene.otp ||
                          scene == DemoAuthScene.newPassword)
                  ? withProviders
                        ? -18
                        : -9
                  : heroY,
              left: 0,
              right: 0,
              height: enDark ? 558 : heroHeight,
              child: Image.asset(
                'assets/figma/onboarding/restaurants.jpg',
                fit: enDark || arLightWithProviders || arLightRecovery
                    ? BoxFit.fill
                    : BoxFit.cover,
                excludeFromSemantics: true,
              ),
            ),
            Positioned(
              top: scene.panelY,
              left: 0,
              right: 0,
              bottom: 0,
              child: ClipRRect(
                borderRadius: const BorderRadius.vertical(
                  top: Radius.circular(27),
                ),
                child: ColoredBox(
                  color: p.card,
                  child: panelStrip == null
                      ? null
                      : Column(
                          children: [
                            SizedBox(height: panelStrip),
                            Expanded(
                              child: ColoredBox(
                                color: p.background,
                                child: const SizedBox.expand(),
                              ),
                            ),
                          ],
                        ),
                ),
              ),
            ),
            if (widget.preview)
              const Positioned(
                top: 12,
                left: 25,
                child: Text(
                  '9:41',
                  textDirection: TextDirection.ltr,
                  style: TextStyle(
                    fontFamily: 'Almarai',
                    fontSize: 15,
                    height: 1.35,
                    fontWeight: FontWeight.w700,
                    color: Colors.white,
                  ),
                ),
              ),
            if (widget.preview)
              const Positioned(
                top: 16,
                right: 24,
                child: BloomGlyph('signal', color: Colors.white, size: 66),
              ),
            if (scene != DemoAuthScene.signIn)
              PositionedDirectional(
                top: 52,
                start: 16,
                width: 42,
                height: 42,
                child: BloomAction(
                  label: bbCopy(context, 'رجوع', 'Back'),
                  radius: p.dark || arLightRecovery || arLightRegister
                      ? 21
                      : 14,
                  color: p.background,
                  onTap: arLightRegister && !widget.registerHasPrevious
                      ? null
                      : () {
                          if (arLightRegister ||
                              (arLightRecovery && widget.recoveryHasPrevious)) {
                            Navigator.of(context).maybePop();
                          } else if (arLight && arBack != null) {
                            Navigator.of(context).pushReplacement(
                              MaterialPageRoute<void>(builder: _page(arBack)),
                            );
                          } else {
                            Navigator.of(context).maybePop();
                          }
                        },
                  child: Center(
                    child: BloomGlyph(
                      ar ? 'auth-ar-dark-back' : 'auth-back',
                      size: 20,
                      color: p.text,
                    ),
                  ),
                ),
              ),
            _AuthPlaced(
              top: scene.titleY,
              height: scene == DemoAuthScene.otp ? 38 : 44,
              child: Align(
                alignment: AlignmentDirectional.centerStart,
                child: Semantics(
                  header: true,
                  child: Text(
                    bbCopy(context, scene.arTitle, scene.enTitle),
                    style: bbText(27, p.text, weight: 700, line: 38),
                  ),
                ),
              ),
            ),
            _AuthPlaced(
              top: subtitleY,
              height: scene.subHeight,
              child: Align(
                alignment: AlignmentDirectional.centerStart,
                child: Text(
                  bbCopy(context, scene.arSub, scene.enSub),
                  style: bbText(14, p.secondary, line: 20),
                ),
              ),
            ),
            switch (scene) {
              DemoAuthScene.signIn => emailAt(352),
              DemoAuthScene.register => _AuthField(
                top: 298,
                title: bbCopy(context, 'الاسم الكامل', 'Full name'),
                glyph: 'person',
                placeholder: bbCopy(
                  context,
                  'مثال: زينب أحمد',
                  'e.g. Zeinab Ahmad',
                ),
              ),
              DemoAuthScene.forgot => emailAt(547),
              DemoAuthScene.newPassword => passwordAt(
                468,
                bbCopy(context, 'كلمة المرور الجديدة', 'New password'),
                newPass: true,
              ),
              DemoAuthScene.otp => const SizedBox.shrink(),
            },
            if (scene == DemoAuthScene.signIn) ...[
              passwordAt(442, password),
              _AuthPlaced(
                top: 528,
                height: 30,
                child: _AuthTextAction(
                  text: bbCopy(
                    context,
                    'نسيت كلمة المرور؟',
                    'Forgot password?',
                  ),
                  color: p.brand,
                  onTap: arLightSignIn
                      ? () => showBloomPage(
                          context,
                          _page(DemoAuthScene.forgot, recoveryStep: true),
                        )
                      : ar || enDark
                      ? null
                      : () => open(DemoAuthScene.forgot),
                ),
              ),
            ],
            if (register) ...[
              emailAt(386),
              passwordAt(468, password),
              _AuthPlaced(
                top: arLightRegister ? 558 : 556,
                height: 20,
                inset: arLightRegister ? 16 : 20,
                child: const _AuthTerms(),
              ),
            ],
            if (withProviders) ...[
              _AuthPlaced(
                top: register ? 660 : 651,
                height: 26,
                child: _AuthDivider(register: register),
              ),
              _AuthPlaced(
                top: register ? 696 : 697,
                height: 54,
                child: const _AuthProviders(),
              ),
              _AuthPlaced(
                top: 770,
                height: 32,
                child: arLight
                    ? _ArabicLightAuthFooter(
                        register: register,
                        onCreateAccount: register
                            ? null
                            : () => open(DemoAuthScene.register),
                      )
                    : _AuthTextAction(
                        text: register
                            ? bbCopy(
                                context,
                                'عندك حساب؟ سجّل الدخول',
                                'Have an account? Sign in',
                              )
                            : bbCopy(
                                context,
                                'جديد على \u2066BloomBite\u2069؟  أنشئ حسابًا',
                                'New to BloomBite?  Create an account',
                              ),
                        size: 14,
                        alignment: Alignment.center,
                        color: !register && ar ? p.brand : p.text,
                        onTap: ar || enDark
                            ? null
                            : () => open(
                                register
                                    ? DemoAuthScene.signIn
                                    : DemoAuthScene.register,
                              ),
                      ),
              ),
            ],
            if (scene == DemoAuthScene.forgot) ...[
              _AuthPlaced(
                top: 487,
                height: 44,
                child: _AuthRecoveryMethod(
                  phone: _phoneMethod,
                  onChange: ar || enDark
                      ? null
                      : (phone) => setState(() => _phoneMethod = phone),
                ),
              ),
              const _AuthPlaced(
                top: 639,
                height: 38,
                child: _AuthRecoveryInfo(),
              ),
              _AuthPlaced(
                top: 765,
                height: 32,
                child: arLightRecovery
                    ? Center(
                        child: Text.rich(
                          TextSpan(
                            text: 'تذكّرتها؟ ',
                            children: [
                              TextSpan(
                                text: 'رجوع لتسجيل الدخول',
                                style: TextStyle(color: p.brand),
                              ),
                            ],
                          ),
                          style: bbText(14, p.text, weight: 700, line: 19),
                        ),
                      )
                    : _AuthTextAction(
                        text: bbCopy(
                          context,
                          'تذكّرتها؟ رجوع لتسجيل الدخول',
                          'Remembered it? Back to sign in',
                        ),
                        color: p.text,
                        size: 14,
                        alignment: Alignment.center,
                        onTap: ar || enDark
                            ? null
                            : () => open(DemoAuthScene.signIn),
                      ),
              ),
            ],
            if (scene == DemoAuthScene.otp) ...[
              _AuthPlaced(
                top: 499,
                height: 20,
                child: _AuthTextAction(
                  text: bbCopy(context, 'تعديل البريد', 'Edit email'),
                  color: p.text,
                  // Edit email is active on the Light boards only; the captured
                  // Dark OTP frames leave it inactive.
                  onTap: p.dark ? null : () => open(DemoAuthScene.forgot),
                ),
              ),
              const _AuthPlaced(
                top: 551,
                height: 72,
                inset: 30,
                child: _AuthOtp(),
              ),
              const _AuthPlaced(top: 647, height: 16, child: _AuthOtpTimer()),
            ],
            if (scene == DemoAuthScene.newPassword)
              passwordAt(
                550,
                bbCopy(context, 'تأكيد كلمة المرور', 'Confirm password'),
                newPass: true,
              ),
            _AuthPlaced(
              top: scene.actionY,
              height: 54,
              child: BloomAction(
                color: p.brand,
                radius: p.dark || arLight ? 27 : 18,
                shadow: p.dark || arLight ? const [] : bbBrandShadow,
                onTap: arLightRecovery && scene == DemoAuthScene.newPassword
                    ? finishRecovery
                    : primaryPage == null
                    ? null
                    : () => showBloomPage(context, primaryPage),
                child: Center(
                  child: Text(
                    bbCopy(context, scene.arAction, scene.enAction),
                    style: bbText(16, Colors.white, weight: 700, line: 23),
                  ),
                ),
              ),
            ),
            if (widget.preview)
              const WelcomeIndicator(color: Color(0xff131311)),
          ],
        ),
      ),
    );
  }
}

class _ArabicLightAuthFooter extends StatelessWidget {
  const _ArabicLightAuthFooter({required this.register, this.onCreateAccount});
  final bool register;
  final VoidCallback? onCreateAccount;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final text = Text.rich(
      TextSpan(
        text: register ? 'عندك حساب؟ ' : 'جديد على \u2066BloomBite\u2069؟ ',
        children: [
          TextSpan(
            text: register ? 'سجّل الدخول' : 'أنشئ حسابًا',
            style: TextStyle(color: p.brand),
          ),
        ],
      ),
      style: bbText(14, const Color(0xff050404), weight: 700, line: 19),
    );
    return Center(
      child: onCreateAccount == null
          ? text
          : BloomAction(
              label: 'أنشئ حسابًا',
              radius: 8,
              onTap: onCreateAccount,
              child: Center(child: text),
            ),
    );
  }
}

class _AuthPlaced extends StatelessWidget {
  const _AuthPlaced({
    required this.top,
    required this.height,
    required this.child,
    this.inset = 16,
  });
  final double top, height, inset;
  final Widget child;
  @override
  Widget build(BuildContext context) => Positioned(
    top: top,
    left: inset,
    right: inset,
    height: height,
    child: child,
  );
}

class _AuthField extends StatelessWidget {
  const _AuthField({
    required this.top,
    required this.title,
    required this.glyph,
    required this.placeholder,
    this.eye = false,
    this.eyeTopOffset = 0,
    this.ltr = false,
  });
  final double top, eyeTopOffset;
  final String title, glyph, placeholder;
  final bool eye, ltr;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final arLight = !p.dark && Directionality.of(context) == TextDirection.rtl;
    return _AuthPlaced(
      top: top,
      height: 78,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          SizedBox(
            height: 23,
            child: Align(
              alignment: AlignmentDirectional.centerStart,
              child: Text(
                title,
                style: bbText(13, p.text, weight: 700, line: 18),
              ),
            ),
          ),
          const SizedBox(height: 5),
          Container(
            height: 50,
            padding: const EdgeInsets.symmetric(horizontal: 14),
            decoration: BoxDecoration(
              color: p.dark
                  ? const Color(0xff22262e)
                  : arLight
                  ? const Color(0xfff4f4f5)
                  : const Color(0xfff7f7f8),
              borderRadius: BorderRadius.circular(16),
            ),
            child: Row(
              children: [
                BloomGlyph('auth-$glyph', size: 20, color: p.muted),
                const SizedBox(width: 10),
                Expanded(
                  child: Align(
                    alignment: AlignmentDirectional.centerStart,
                    child: Text(
                      placeholder,
                      textDirection: ltr ? TextDirection.ltr : null,
                      style: bbText(14, p.secondary, line: 20),
                    ),
                  ),
                ),
                if (eye)
                  Transform.translate(
                    offset: Offset(0, eyeTopOffset),
                    child: BloomGlyph('auth-eye', color: p.text),
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _AuthTextAction extends StatelessWidget {
  const _AuthTextAction({
    required this.text,
    required this.color,
    this.size = 13,
    this.alignment = AlignmentDirectional.centerStart,
    this.onTap,
  });
  final String text;
  final Color color;
  final double size;
  final AlignmentGeometry alignment;
  final VoidCallback? onTap;
  @override
  Widget build(BuildContext context) => BloomAction(
    onTap: onTap,
    radius: 8,
    child: Align(
      alignment: alignment,
      child: Text(
        text,
        style: bbText(size, color, weight: 700, line: size + 5),
      ),
    ),
  );
}

class _AuthTerms extends StatelessWidget {
  const _AuthTerms();
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final arLight = !p.dark && Directionality.of(context) == TextDirection.rtl;
    return Row(
      children: [
        Semantics(
          checked: true,
          enabled: false,
          child: Container(
            width: 20,
            height: 20,
            decoration: BoxDecoration(
              color: p.brand,
              borderRadius: BorderRadius.circular(5),
            ),
            child: const Center(
              child: Icon(Icons.check, color: Colors.white, size: 13),
            ),
          ),
        ),
        const SizedBox(width: 8),
        Flexible(
          child: arLight
              ? Text.rich(
                  TextSpan(
                    text: 'أوافق على ',
                    children: [
                      TextSpan(
                        text: 'الشروط والأحكام وسياسة الخصوصية',
                        style: TextStyle(
                          color: p.brand,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ],
                  ),
                  style: bbText(13, p.secondary, line: 15),
                )
              : Text(
                  bbCopy(
                    context,
                    'أوافق على الشروط والأحكام وسياسة الخصوصية',
                    'I agree to the Terms & Conditions and Privacy Policy',
                  ),
                  style: bbText(13, p.secondary, line: 15),
                ),
        ),
      ],
    );
  }
}

class _AuthDivider extends StatelessWidget {
  const _AuthDivider({required this.register});
  final bool register;
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    return Row(
      children: [
        Expanded(
          child: ColoredBox(color: p.border, child: const SizedBox(height: 1)),
        ),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 12),
          child: Text(
            register
                ? bbCopy(context, 'أو سجّل باستخدام', 'Or sign up with')
                : bbCopy(context, 'أو سجل الدخول باستخدام', 'Or sign in with'),
            style: bbText(13, p.muted, line: 18),
          ),
        ),
        Expanded(
          child: ColoredBox(color: p.border, child: const SizedBox(height: 1)),
        ),
      ],
    );
  }
}

class _AuthProviders extends StatelessWidget {
  const _AuthProviders();
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    return Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        for (final (key, name) in const [
          ('google', 'Google'),
          ('apple', 'Apple'),
          ('facebook', 'Facebook'),
        ])
          SizedBox(
            width: 110,
            child: BloomAction(
              radius: 16,
              color: p.background,
              border: p.dark ? p.border : const Color(0xfff3f4f6),
              label: bbCopy(
                context,
                'المتابعة عبر $name',
                'Continue with $name',
              ),
              child: Center(
                child: BloomGlyph(
                  'auth-$key',
                  color: p.dark && key == 'apple' ? p.text : null,
                ),
              ),
            ),
          ),
      ],
    );
  }
}

class _AuthRecoveryMethod extends StatelessWidget {
  const _AuthRecoveryMethod({required this.phone, this.onChange});
  final bool phone;
  final ValueChanged<bool>? onChange;
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    return Container(
      padding: const EdgeInsets.all(4),
      decoration: BoxDecoration(
        color: p.elevated,
        borderRadius: BorderRadius.circular(16),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          for (final method in [false, true]) ...[
            if (method) const SizedBox(width: 4),
            Expanded(
              child: BloomAction(
                color: (phone == method) ? p.background : Colors.transparent,
                selected: phone == method,
                radius: 12,
                onTap: onChange == null ? null : () => onChange!(method),
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    BloomGlyph(
                      method ? 'auth-ar-dark-phone' : 'auth-ar-dark-methodMail',
                      size: 16,
                      color: phone == method ? p.text : p.muted,
                    ),
                    const SizedBox(width: 8),
                    Text(
                      method
                          ? bbCopy(context, 'رقم الجوال', 'Phone number')
                          : bbCopy(context, 'البريد الإلكتروني', 'Email'),
                      style: bbText(
                        13,
                        phone == method ? p.text : p.muted,
                        weight: phone == method ? 700 : 400,
                        line: 15,
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _AuthRecoveryInfo extends StatelessWidget {
  const _AuthRecoveryInfo();
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final ink = p.dark ? const Color(0xff8ab4ff) : const Color(0xff1d4ed8);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12),
      decoration: BoxDecoration(
        color: p.dark ? const Color(0xff142036) : const Color(0xffeff6ff),
        borderRadius: BorderRadius.circular(14),
      ),
      child: Row(
        children: [
          BloomGlyph('auth-ar-dark-info', color: ink, size: 18),
          const SizedBox(width: 8),
          Flexible(
            child: Text(
              bbCopy(
                context,
                'رح يوصلك رمز من ٤ أرقام، صالح لمدة ١٠ دقائق.',
                "You'll receive a 4-digit code, valid for 10 minutes.",
              ),
              style: bbText(12, ink, line: 13),
            ),
          ),
        ],
      ),
    );
  }
}

class _AuthOtp extends StatelessWidget {
  const _AuthOtp();
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final arLight = !p.dark && Directionality.of(context) == TextDirection.rtl;
    return Semantics(
      label: bbCopy(context, 'مثال على رمز التحقق', 'Verification code demo'),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          for (var i = 0; i < 4; i++)
            Container(
              width: 72,
              height: 72,
              alignment: Alignment.center,
              decoration: BoxDecoration(
                color: i < 2 ? p.wash : p.elevated,
                border: p.dark || arLight
                    ? Border.all(
                        color: i < 3 ? p.brand : p.border,
                        width: i == 2 ? 2 : 1,
                      )
                    : null,
                borderRadius: BorderRadius.circular(
                  p.dark || arLight ? 18 : 20,
                ),
              ),
              child: switch (i) {
                0 || 1 => Text(
                  i == 0 ? '3' : '7',
                  style: bbText(28, p.text, weight: 800, line: 31),
                ),
                2 => ColoredBox(
                  color: p.brand,
                  child: const SizedBox(width: 2, height: 28),
                ),
                _ => null,
              },
            ),
        ],
      ),
    );
  }
}

class _AuthOtpTimer extends StatelessWidget {
  const _AuthOtpTimer();
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    return Row(
      mainAxisAlignment: MainAxisAlignment.center,
      children: [
        BloomGlyph('auth-ar-dark-timer', size: 16, color: p.muted),
        const SizedBox(width: 6),
        Text(
          bbCopy(context, 'إعادة الإرسال خلال', 'Resend in'),
          style: bbText(13, p.muted, line: 16),
        ),
        const SizedBox(width: 6),
        Text(
          '00:45',
          textDirection: TextDirection.ltr,
          style: bbText(13, p.brand, weight: 700, line: 16),
        ),
      ],
    );
  }
}
