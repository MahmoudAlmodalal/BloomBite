import 'package:flutter/foundation.dart';

import 'product_screen.dart';

final class DemoLine {
  const DemoLine(
    this.id,
    this.descriptionAr,
    this.descriptionEn,
    this.price,
    this.quantity, {
    required this.pizza,
  });
  final String id, descriptionAr, descriptionEn;
  final int price, quantity;
  final bool pizza;
  String description({required bool english}) =>
      english ? descriptionEn : descriptionAr;
  int get extended => price * quantity;
  DemoLine withQuantity(int value) =>
      DemoLine(id, descriptionAr, descriptionEn, price, value, pizza: pizza);
}

/// Session-only Figma cart. No disk, order submission, account or payment API.
final class DemoCart extends ChangeNotifier {
  DemoCart()
    : _items = [
        DemoLine(
          'pizza:medium:classic:',
          'وسط • عجينة تقليدية',
          'Medium • Classic crust',
          22,
          1,
          pizza: true,
        ),
        DemoLine(
          'burger',
          'لحم بقر • بطاطا',
          'Beef • Fries',
          25,
          1,
          pizza: false,
        ),
      ];

  DemoCart.empty() : _items = [];

  List<DemoLine> _items;
  List<DemoLine> get items => List.unmodifiable(_items);
  int get count => _items.fold(0, (n, e) => n + e.quantity);
  int get subtotal => _items.fold(0, (n, e) => n + e.extended);
  int get fee => _items.isEmpty ? 0 : 10;
  int get discount => _items.isEmpty ? 0 : 5;
  int get total => subtotal + fee - discount;

  void change(String id, int delta) {
    if (delta == 0 || !_items.any((item) => item.id == id)) return;
    _items = [
      for (final item in _items)
        if (item.id != id)
          item
        else if (item.quantity + delta > 0)
          item.withQuantity(item.quantity + delta),
    ];
    notifyListeners();
  }

  void addPizza(PizzaConfiguration configuration) {
    if (configuration.quantity < 1 || configuration.unitPrice < 1) return;
    if (_items.any((item) => item.id == configuration.key)) {
      change(configuration.key, configuration.quantity);
    } else {
      _items = [
        DemoLine(
          configuration.key,
          configuration.descriptionAr,
          configuration.descriptionEn,
          configuration.unitPrice,
          configuration.quantity,
          pizza: true,
        ),
        ..._items,
      ];
      notifyListeners();
    }
  }
}
