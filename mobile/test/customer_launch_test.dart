import 'package:bloombite/features/catalog/catalog_repository.dart';
import 'package:bloombite/main.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  const qa = bool.fromEnvironment('BB_QA_PREVIEWS');
  test('native startup and normal web links always use the live services', () {
    for (final uri in [null, Uri.parse('https://app.example/?preview=1')]) {
      final app = BloomBiteApp.fromLaunchUri(uri);
      expect(app.session, isNotNull);
      addTearDown(app.session!.dispose);
      expect(app.preview, isFalse);
      expect(app.previewBoard, isNull);
      expect(app.repository, isA<HttpCatalogRepository>());
    }
  });

  test('only a QA web build can launch a fixture from a shared URL', () {
    final app = BloomBiteApp.fromLaunchUri(
      Uri.parse('https://app.example/?lang=en&theme=dark&screen=orders'),
    );
    expect(app.english, isTrue);
    expect(app.dark, isTrue);
    if (qa) {
      expect(app.preview, isTrue);
      expect(app.previewBoard, 'orders');
      expect(app.session, isNull);
      expect(app.repository, isNull);
    } else {
      expect(app.preview, isFalse);
      expect(app.previewBoard, isNull);
      expect(app.session, isNotNull);
      addTearDown(app.session!.dispose);
      expect(app.repository, isA<HttpCatalogRepository>());
    }
  });
}
