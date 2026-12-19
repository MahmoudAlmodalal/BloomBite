import 'package:flutter/foundation.dart';

import '../catalog/catalog_repository.dart';

class CartLine {
  CartLine(
    this.restaurantId,
    this.itemId,
    this.name,
    this.quantity,
    this.selections,
    this.choiceNames,
    this.price,
  );
  final String restaurantId, itemId;
  final LocalizedText name;
  final int quantity;
  final List<Map<String, String>> selections;
  final List<LocalizedText> choiceNames;
  final Price price;

  String get key => configuration(restaurantId, itemId, selections);

  static String configuration(
    String restaurant,
    String item,
    List<Map<String, String>> selections,
  ) {
    final choices =
        selections.map((s) => '${s['group_id']!}:${s['choice_id']!}').toList()
          ..sort();
    return [restaurant, item, ...choices].join('/');
  }
}

class LiveCart extends ChangeNotifier {
  LiveCart(this.repository);
  final CatalogRepository repository;
  List<CartLine> _lines = [];
  List<CartLine> get lines => List.unmodifiable(_lines);
  int get count => _lines.fold(0, (sum, l) => sum + l.quantity);
  int get subtotal => _lines.fold(0, (sum, l) => sum + l.price.cents);
  bool _disposed = false;

  Future<void> add(
    String restaurantId,
    Product product,
    Map<String, Set<ProductChoice>> selected,
    int quantity,
  ) async {
    final dish = product.dish;
    final before = _lines;
    if (before.isNotEmpty &&
        (before.first.restaurantId != restaurantId ||
            before.first.price.currency != dish.price.currency))
      throw const FormatException();
    final selections = <Map<String, String>>[];
    final names = <LocalizedText>[];
    int unit = dish.price.cents;
    for (final group in product.groups) {
      for (final choice in selected[group.id] ?? const <ProductChoice>{}) {
        selections.add({'group_id': group.id, 'choice_id': choice.id});
        names.add(choice.name);
        unit += choice.delta;
      }
    }
    final key = CartLine.configuration(restaurantId, dish.id, selections);
    final index = before.indexWhere((line) => line.key == key);
    final combined = quantity + (index < 0 ? 0 : before[index].quantity);
    if (combined < 1 || combined > 99) throw const FormatException();
    final current = await repository.getProduct(restaurantId, dish.id);
    if (current.revision != product.revision ||
        !current.open ||
        current.paused ||
        !current.inStock)
      throw const FormatException();
    final total = await repository.calculate(
      restaurantId,
      dish.id,
      combined,
      selections,
    );
    if (_disposed ||
        before != _lines ||
        total.currency != dish.price.currency ||
        total.cents != unit * combined)
      throw const FormatException();
    final line = CartLine(
      restaurantId,
      dish.id,
      dish.name,
      combined,
      selections,
      names,
      total,
    );
    _lines = [...before];
    if (index < 0) {
      _lines.add(line);
    } else {
      _lines[index] = line;
    }
    notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }
}
