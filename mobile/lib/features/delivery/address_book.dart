import 'package:material_ui/material_ui.dart';

import '../identity/customer_session.dart';
import 'destination.dart';

class AddressBook extends StatefulWidget {
  const AddressBook({super.key, required this.session, required this.editor});
  final CustomerSession session;
  final Widget Function(DeliveryDestination? saved) editor;

  @override
  State<AddressBook> createState() => _AddressBookState();
}

class _AddressBookState extends State<AddressBook> {
  List<DeliveryDestination> addresses = [];
  bool busy = false;
  bool failed = false;

  String copy(String en, String ar) =>
      Localizations.localeOf(context).languageCode == 'en' ? en : ar;

  @override
  void initState() {
    super.initState();
    load();
  }

  Future<void> load([AccountData? change]) async {
    if (busy) return;
    setState(() {
      busy = true;
      failed = false;
    });
    try {
      addresses = await widget.session.addresses(change: change);
    } catch (_) {
      addresses = [];
      failed = true;
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> edit([DeliveryDestination? saved]) async {
    final rows = await Navigator.of(context).push(
      MaterialPageRoute<List<DeliveryDestination>>(
        builder: (_) => widget.editor(saved),
      ),
    );
    if (!mounted) return;
    if (rows == null) {
      await load();
    } else {
      setState(() => addresses = rows);
    }
  }

  Future<void> remove(DeliveryDestination row) async {
    final agreed = await showDialog<bool>(
      context: context,
      builder: (dialog) => AlertDialog(
        title: Text(row.name!),
        content: Text(
          copy(
            'Remove this address from your account?',
            'هل تريد حذف هذا العنوان من حسابك؟',
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialog, false),
            child: Text(copy('Cancel', 'إلغاء')),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(dialog, true),
            child: Text(copy('Delete address', 'حذف العنوان')),
          ),
        ],
      ),
    );
    if (mounted && agreed == true) {
      await load({'action': 'remove', ...row.reference});
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(copy('Delivery addresses', 'عناوين التوصيل'))),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(20),
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 460),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                spacing: 12,
                children: [
                  if (busy)
                    const LinearProgressIndicator()
                  else if (failed) ...[
                    Text(
                      copy(
                        'Could not load your addresses.',
                        'تعذّر تحميل عناوينك.',
                      ),
                    ),
                    OutlinedButton(
                      onPressed: () => load(),
                      child: Text(copy('Retry', 'إعادة المحاولة')),
                    ),
                  ] else ...[
                    for (final row in addresses) card(row),
                    FilledButton(
                      onPressed: () => edit(),
                      child: Text(copy('Add address', 'إضافة عنوان')),
                    ),
                  ],
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget card(DeliveryDestination row) => Card.outlined(
    child: Padding(
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        spacing: 6,
        children: [
          Text(row.name!, style: Theme.of(context).textTheme.titleMedium),
          if (row.isDefault) Text(copy('Default', 'الافتراضي')),
          if (row.id == widget.session.destination.value?.id)
            Text(copy('Selected', 'المحدد')),
          Text(row.address),
          if (row.instructions.isNotEmpty) Text(row.instructions),
          Wrap(
            children: [
              FilledButton(
                onPressed: () {
                  widget.session.destination.value = row;
                  Navigator.of(context).pop();
                },
                child: Text(copy('Use address', 'استخدام العنوان')),
              ),
              if (!row.isDefault)
                TextButton(
                  onPressed: () =>
                      load({'action': 'default', ...row.reference}),
                  child: Text(copy('Make default', 'تعيين كافتراضي')),
                ),
              TextButton(
                onPressed: () => edit(row),
                child: Text(copy('Edit', 'تعديل')),
              ),
              TextButton(
                onPressed: () => remove(row),
                child: Text(copy('Remove', 'إزالة')),
              ),
            ],
          ),
        ],
      ),
    ),
  );
}
