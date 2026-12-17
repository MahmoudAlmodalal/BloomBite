import 'package:web/web.dart' as browser;

// Shared with the Next.js client. The notification contains no account data.
const _key = 'bloombite-session';

Stream<void> changes() => browser.EventStreamProviders.storageEvent
    .forTarget(browser.window)
    .where((event) => event.key == _key)
    .map<void>((_) {});

void publish() {
  try {
    browser.window.localStorage.setItem(
      _key,
      DateTime.now().microsecondsSinceEpoch.toString(),
    );
  } catch (_) {
    // Restricted browsers can block storage. Resume still verifies the cookie.
  }
}
