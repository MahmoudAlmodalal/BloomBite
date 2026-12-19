import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import 'catalog_repository.dart';

/// Key each menu by its slug so navigation replaces the pending request.
/// Rebuilding for theme or language changes keeps the current read.
class CatalogRequest<T> extends StatefulWidget {
  const CatalogRequest({
    super.key,
    required this.load,
    required this.builder,
    this.onBack,
  });

  final Future<T> Function() load;
  final Widget Function(BuildContext, T) builder;
  final VoidCallback? onBack;

  static VoidCallback? retryOf<R>(BuildContext context) =>
      context.findAncestorStateOfType<_CatalogRequestState<R>>()?._retry;

  @override
  State<CatalogRequest<T>> createState() => _CatalogRequestState<T>();
}

class _CatalogRequestState<T> extends State<CatalogRequest<T>> {
  Future<T>? _request;

  void _retry() => setState(() => _request = null);

  @override
  Widget build(BuildContext context) {
    final colors = BloomColors.of(context);
    return FutureBuilder<T>(
      // Attach the listener in the same frame, even for immediate failures.
      future: _request ??= Future<T>.sync(widget.load),
      builder: (context, snapshot) {
        if (snapshot.connectionState != ConnectionState.done) {
          return Center(
            child: Padding(
              padding: const EdgeInsets.all(24),
              child: CircularProgressIndicator(
                color: colors.brandText,
                semanticsLabel: bbCopy(context, 'جارٍ التحميل', 'Loading'),
              ),
            ),
          );
        }
        if (!snapshot.hasError) {
          return widget.builder(context, snapshot.requireData);
        }
        final error = snapshot.error;
        final missing = error is CatalogUnavailable && widget.onBack != null;
        final product = missing && error.product;
        return Center(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  product
                      ? bbCopy(
                          context,
                          'هذا الطبق غير متاح.',
                          'This dish is unavailable.',
                        )
                      : missing
                      ? bbCopy(
                          context,
                          'هذا المطعم غير متاح.',
                          'This restaurant is unavailable.',
                        )
                      : bbCopy(
                          context,
                          'تعذر تحميل البيانات.',
                          'Could not load the catalog.',
                        ),
                  textAlign: TextAlign.center,
                  style: bbText(16, colors.text, weight: 700),
                ),
                const SizedBox(height: 12),
                BloomAction(
                  onTap: missing ? widget.onBack : _retry,
                  color: colors.wash,
                  child: Padding(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 20,
                      vertical: 14,
                    ),
                    child: Text(
                      product
                          ? bbCopy(context, 'رجوع', 'Back')
                          : missing
                          ? bbCopy(
                              context,
                              'العودة إلى المطاعم',
                              'Back to restaurants',
                            )
                          : bbCopy(context, 'إعادة المحاولة', 'Try again'),
                      textAlign: TextAlign.center,
                      style: bbText(16, colors.brandText, weight: 700),
                    ),
                  ),
                ),
              ],
            ),
          ),
        );
      },
    );
  }
}
