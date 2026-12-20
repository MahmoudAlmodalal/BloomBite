import 'package:material_ui/material_ui.dart';

import '../identity/customer_session.dart';

class DriverHistory extends StatelessWidget {
  const DriverHistory({
    super.key,
    required this.data,
    required this.label,
    required this.changeDay,
  });

  final AccountData data;
  final String Function(String, String) label;
  final ValueChanged<String?>? changeDay;

  @override
  Widget build(BuildContext context) {
    final date = data['date'] as String;
    final day = DateTime.parse('${date}T00:00:00Z');
    final today = DateTime.now().toUtc().toIso8601String().substring(0, 10);
    final trips = (data['trips'] as List).cast<AccountData>();
    final totals = data['cash_totals'] as AccountData;

    VoidCallback? move(int offset) {
      final next = day
          .add(Duration(days: offset))
          .toIso8601String()
          .substring(0, 10);
      if (changeDay == null || next.compareTo(today) > 0) return null;
      return () => changeDay!(next == today ? null : next);
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: 8,
      children: [
        const Divider(),
        Text(
          label('Completed trips', 'الرحلات المكتملة'),
          style: Theme.of(context).textTheme.titleLarge,
        ),
        Text('$date UTC', textDirection: TextDirection.ltr),
        Wrap(
          children: [
            TextButton(
              onPressed: move(-1),
              child: Text(label('Previous day', 'اليوم السابق')),
            ),
            TextButton(
              onPressed: move(1),
              child: Text(label('Next day', 'اليوم التالي')),
            ),
            if (date != today)
              TextButton(
                onPressed: changeDay == null ? null : () => changeDay!(null),
                child: Text(label('Today', 'اليوم')),
              ),
          ],
        ),
        if (trips.isEmpty)
          Text(
            label(
              'No completed trips on this day.',
              'لا توجد رحلات مكتملة في هذا اليوم.',
            ),
          )
        else if (totals.isEmpty)
          Text(label('No cash collected', 'لم يتم تحصيل مبالغ نقدية')),
        for (final entry in totals.entries)
          Text(
            label(
              'Cash collected · ${entry.value} ${entry.key}',
              'النقد المحصّل · ${entry.value} ${entry.key}',
            ),
            style: Theme.of(context).textTheme.titleMedium,
          ),
        for (final trip in trips)
          ListTile(
            contentPadding: EdgeInsets.zero,
            title: Text(
              "${trip['reference']} · ${(trip['completed_at'] as String).substring(11, 16)}",
              textDirection: TextDirection.ltr,
            ),
            subtitle: Text(
              trip['cash_collected'] == null
                  ? label('Prepaid', 'مدفوع مسبقًا')
                  : "${trip['cash_collected']} ${trip['currency']}",
            ),
          ),
      ],
    );
  }
}
