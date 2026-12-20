import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';

import 'driver_test.dart' show account, reply, signIn, start;

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  testWidgets(
    'driver sees refreshed UTC history, cash totals and prepaid trips',
    (tester) async {
      FlutterSecureStorage.setMockInitialValues({});
      var completed = false;
      await start(tester, (request) async {
        if (request.url.path.endsWith('native-login')) {
          return reply({...account, 'token': 'driver-token'});
        }
        final date =
            request.url.queryParameters['history_date'] ?? '2026-04-04';
        final hasTrips = completed && date == '2026-04-04';
        return reply({
          'grant_id': 2,
          'mode': 'platform',
          'enabled': true,
          'available': true,
          'eligible': true,
          'history': {
            'date': date,
            'trips': [
              if (hasTrips) ...[
                {
                  'reference': 'BB-100',
                  'completed_at': '2026-04-04T12:34:56+00:00',
                  'cash_collected': '30.25',
                  'currency': 'ILS',
                },
                {
                  'reference': 'BB-099',
                  'completed_at': '2026-04-04T11:00:00+00:00',
                  'cash_collected': null,
                  'currency': 'ILS',
                },
              ],
            ],
            'cash_totals': {if (hasTrips) 'ILS': '30.25'},
          },
        });
      });
      await signIn(tester);
      expect(find.text('No completed trips on this day.'), findsOneWidget);
      completed = true;

      Future<void> tap(String label) async {
        final button = find.text(label);
        await tester.ensureVisible(button);
        await tester.tap(button);
        await tester.pumpAndSettle();
      }

      await tap('Refresh');
      expect(find.text('2026-04-04 UTC'), findsOneWidget);
      expect(find.text('BB-100 · 12:34'), findsOneWidget);
      expect(find.text('30.25 ILS'), findsOneWidget);
      expect(find.text('BB-099 · 11:00'), findsOneWidget);
      expect(find.text('Prepaid'), findsOneWidget);
      expect(find.text('Cash collected · 30.25 ILS'), findsOneWidget);
      await tap('Previous day');
      await tap('Refresh');
      expect(find.text('2026-04-03 UTC'), findsOneWidget);
      expect(find.text('No completed trips on this day.'), findsOneWidget);
      expect(find.textContaining('30.25'), findsNothing);
      await tap('Next day');
      expect(find.text('Cash collected · 30.25 ILS'), findsOneWidget);
    },
  );
}
