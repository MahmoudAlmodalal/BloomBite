import 'package:material_ui/material_ui.dart';

import 'favorites_controller.dart';

class FavoriteButton extends StatelessWidget {
  const FavoriteButton({
    super.key,
    required this.controller,
    required this.targetType,
    required this.targetId,
    required this.label,
    required this.onRequireSignIn,
  });

  final FavoritesController controller;
  final String targetType;
  final String targetId;
  final String label;
  final VoidCallback onRequireSignIn;

  @override
  Widget build(BuildContext context) {
    final en = Localizations.localeOf(context).languageCode == 'en';
    String copy(String english, String arabic) => en ? english : arabic;

    return ListenableBuilder(
      listenable: controller,
      builder: (context, _) {
        final saved = controller.isSaved(targetType, targetId);
        final busy =
            controller.loading || controller.isBusy(targetType, targetId);
        final failure = controller.failureFor(targetType, targetId);

        return Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          spacing: 6,
          children: [
            OutlinedButton.icon(
              onPressed: busy
                  ? null
                  : () async {
                      if (!controller.authenticated) {
                        onRequireSignIn();
                        return;
                      }
                      final result = await controller.toggle(
                        targetType,
                        targetId,
                      );
                      if (result == FavoriteWriteResult.unauthenticated) {
                        onRequireSignIn();
                      }
                    },
              icon: Icon(
                saved ? Icons.favorite : Icons.favorite_border,
                color: saved ? Theme.of(context).colorScheme.error : null,
              ),
              label: Text(saved ? copy('Saved', 'محفوظ') : copy('Save', 'حفظ')),
            ),
            if (failure != null)
              Wrap(
                spacing: 8,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  Text(
                    copy(
                      'Could not update favorite. Previous state restored.',
                      'تعذّر تحديث المفضلة. تمت استعادة الحالة السابقة.',
                    ),
                    style: Theme.of(context).textTheme.bodySmall
                        ?.copyWith(color: Theme.of(context).colorScheme.error),
                  ),
                  TextButton(
                    onPressed: busy
                        ? null
                        : () => controller.toggle(targetType, targetId),
                    child: Text(copy('Retry', 'إعادة المحاولة')),
                  ),
                  TextButton(
                    onPressed: () =>
                        controller.clearFailure(targetType, targetId),
                    child: Text(copy('Dismiss', 'إغلاق')),
                  ),
                ],
              ),
          ],
        );
      },
    );
  }
}
