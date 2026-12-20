import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../identity/customer_session.dart';
import '../orders/live_orders.dart';

class SavedMethodsScreen extends StatefulWidget {
  const SavedMethodsScreen({super.key, required this.session});

  final CustomerSession session;

  @override
  State<SavedMethodsScreen> createState() => _SavedMethodsScreenState();
}

class _SavedMethodsScreenState extends State<SavedMethodsScreen> {
  late final _owner = widget.session.user?.id;
  late Future<List<SavedPaymentMethod>?> _methods = SavedPaymentMethod.load(
    widget.session,
  );
  bool _busy = false;

  Future<void> _remove(String id) async {
    if (_busy) return;
    setState(() => _busy = true);
    try {
      await widget.session.removePaymentMethod(id);
    } catch (_) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            bbCopy(context, 'تعذّر تأكيد الحذف', 'Could not confirm removal'),
          ),
        ),
      );
    } finally {
      if (mounted) {
        setState(() {
          _busy = false;
          _methods = SavedPaymentMethod.load(widget.session);
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(
      title: Text(bbCopy(context, 'طرق الدفع', 'Payment methods')),
    ),
    body: ListenableBuilder(
      listenable: widget.session,
      builder: (context, _) {
        if (_owner != widget.session.user?.id ||
            !widget.session.hasCustomerAccess) {
          return const SizedBox.shrink();
        }
        return FutureBuilder<List<SavedPaymentMethod>?>(
          future: _methods,
          builder: (context, snapshot) {
            if (snapshot.connectionState != ConnectionState.done) {
              return const Center(child: CircularProgressIndicator());
            }
            if (snapshot.hasError) {
              return Center(
                child: OutlinedButton(
                  onPressed: () => setState(
                    () => _methods = SavedPaymentMethod.load(widget.session),
                  ),
                  child: Text(bbCopy(context, 'إعادة المحاولة', 'Retry')),
                ),
              );
            }
            final methods = snapshot.data;
            if (methods == null || methods.isEmpty) {
              return Center(
                child: Text(
                  bbCopy(context, 'لا توجد طرق محفوظة', 'No saved methods'),
                ),
              );
            }
            return ListView(
              children: [
                for (final item in methods)
                  ListTile(
                    title: Text(item.mask, textDirection: TextDirection.ltr),
                    trailing: TextButton(
                      onPressed: _busy ? null : () => _remove(item.id),
                      child: Text(bbCopy(context, 'حذف', 'Remove')),
                    ),
                  ),
              ],
            );
          },
        );
      },
    ),
  );
}
