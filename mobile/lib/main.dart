import 'package:flutter/foundation.dart';
import 'package:material_ui/material_ui.dart';

import 'design/bloom_design.dart';
import 'design/bloom_page.dart';
import 'features/discovery/categories_screen.dart';
import 'features/discovery/no_results_screen.dart';
import 'features/discovery/pizza_screen.dart';
import 'features/discovery/search_screen.dart';
import 'features/home/home_screen.dart';

void main() {
  // Local Flutter web preview controls; the native app starts in Arabic Light.
  final preview = kIsWeb ? Uri.base.queryParameters : const <String, String>{};
  runApp(
    BloomBiteApp(
      english: preview['lang'] == 'en',
      dark: preview['theme'] == 'dark',
      preview: kIsWeb,
    ),
  );
}

class BloomBiteApp extends StatelessWidget {
  const BloomBiteApp({
    super.key,
    this.english = false,
    this.dark = false,
    this.preview = false,
  });
  final bool english, dark, preview;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors(dark);
    return MaterialApp(
      title: 'BloomBite',
      debugShowCheckedModeBanner: false,
      supportedLocales: const [Locale('ar'), Locale('en')],
      locale: Locale(english ? 'en' : 'ar'),
      localizationsDelegates: GlobalMaterialLocalizations.delegates,
      theme: ThemeData(
        brightness: dark ? Brightness.dark : Brightness.light,
        fontFamily: 'Almarai',
        scaffoldBackgroundColor: p.background,
        colorScheme: ColorScheme.fromSeed(
          seedColor: p.brand,
          brightness: dark ? Brightness.dark : Brightness.light,
        ),
      ),
      home: Builder(
        builder: (context) {
          Widget pizza(BuildContext _) => PizzaScreen(preview: preview);
          Widget categories(BuildContext _) =>
              CategoriesScreen(preview: preview, onPizza: pizza);
          Widget empty(BuildContext _) =>
              NoResultsScreen(preview: preview, onCategories: categories);
          Widget search(BuildContext _) =>
              SearchScreen(preview: preview, onEmpty: empty, onPizza: pizza);
          return HomeScreen(
            preview: preview,
            onSearch: () => showBloomPage(context, search),
            onResults: () => showBloomPage(context, pizza),
            onCategories: () => showBloomPage(context, categories),
          );
        },
      ),
    );
  }
}
