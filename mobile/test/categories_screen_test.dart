import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:bloombite/features/catalog/catalog_repository.dart';
import 'package:bloombite/features/discovery/categories_repository.dart';
import 'package:bloombite/features/discovery/categories_screen.dart';
import 'package:bloombite/features/discovery/discovery_repository.dart';

class _FakeCategoriesRepository implements CategoriesRepository {
  _FakeCategoriesRepository(this.categories);

  final List<MarketplaceCategory> categories;

  @override
  Future<List<MarketplaceCategory>> fetchCategories({
    String? latitude,
    String? longitude,
    String? slug,
  }) async {
    return categories;
  }
}

void main() {
  const restaurantId = '11111111-1111-4111-8111-111111111111';
  const dishId = '22222222-2222-4222-8222-222222222222';

  final sampleCategories = [
    const MarketplaceCategory(
      id: '33333333-3333-4333-8333-333333333333',
      slug: 'burgers',
      name: LocalizedText(ar: 'برجر', en: 'Burgers'),
      imageUrl: null,
      sortOrder: 0,
      items: [
        DiscoveryRestaurant(
          id: restaurantId,
          slug: 'burger-house',
          name: LocalizedText(ar: 'بيت البرجر', en: 'Burger House'),
          description: LocalizedText(ar: 'وصف', en: 'Grill'),
          imageUrl: null,
          open: false,
          paused: true,
        ),
      ],
    ),
    const MarketplaceCategory(
      id: '44444444-4444-4444-8444-444444444444',
      slug: 'pizza',
      name: LocalizedText(ar: 'بيتزا', en: 'Pizza'),
      imageUrl: null,
      sortOrder: 1,
      items: [
        DiscoveryProduct(
          id: dishId,
          restaurantId: restaurantId,
          restaurantSlug: 'burger-house',
          restaurantName: LocalizedText(ar: 'بيت البرجر', en: 'Burger House'),
          name: LocalizedText(ar: 'مارغريتا', en: 'Margherita'),
          description: LocalizedText(ar: 'طبق', en: 'Classic'),
          imageUrl: null,
          price: Price(amount: '24.00', currency: 'ILS'),
          open: true,
          paused: false,
          inStock: false,
        ),
      ],
    ),
  ];

  testWidgets('follows order, shows availability, and opens restaurant/dish', (
    tester,
  ) async {
    final pushed = <String>[];
    await tester.pumpWidget(
      MaterialApp(
        theme: ThemeData.light(),
        home: Directionality(
          textDirection: TextDirection.ltr,
          child: CategoriesScreen(
            preview: false,
            repository: _FakeCategoriesRepository(sampleCategories),
          ),
        ),
        onGenerateRoute: (settings) {
          pushed.add(settings.name ?? '');
          return MaterialPageRoute<void>(
            builder: (_) => Scaffold(body: Text('ROUTE:${settings.name}')),
          );
        },
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Burgers (1)'), findsOneWidget);
    expect(find.text('Pizza (1)'), findsOneWidget);
    expect(find.text('Closed'), findsOneWidget);
    expect(find.text('Ordering paused'), findsOneWidget);

    await tester.tap(
      find.byKey(const ValueKey('category-target-restaurant-$restaurantId')),
    );
    await tester.pumpAndSettle();
    expect(pushed.last, '/restaurants/burger-house');

    tester.state<NavigatorState>(find.byType(Navigator)).pop();
    await tester.pumpAndSettle();

    await tester.tap(find.byKey(const ValueKey('category-chip-pizza')));
    await tester.pumpAndSettle();
    expect(find.text('Sold out'), findsOneWidget);

    await tester.tap(
      find.byKey(const ValueKey('category-target-product-$dishId')),
    );
    await tester.pumpAndSettle();
    expect(pushed.last, '/products/$restaurantId/$dishId');
  });

  testWidgets('shows empty state when no categories have visible listings', (
    tester,
  ) async {
    await tester.pumpWidget(
      MaterialApp(
        theme: ThemeData.light(),
        home: Directionality(
          textDirection: TextDirection.ltr,
          child: CategoriesScreen(
            preview: false,
            repository: _FakeCategoriesRepository(const []),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(
      find.text('No categories have available listings for this area.'),
      findsOneWidget,
    );
  });
}
