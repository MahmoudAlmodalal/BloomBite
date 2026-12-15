import 'package:flutter/foundation.dart';

import 'product_screen.dart';

final class DemoLine {
  const DemoLine(
    this.id,
    this.description,
    this.price,
    this.quantity, {
    required this.pizza,
  });
  final String id, description;
  final int price, quantity;
  final bool pizza;
  int get extended => price * quantity;
  DemoLine withQuantity(int value) =>
      DemoLine(id, description, price, value, pizza: pizza);
}

/// Session-only Figma cart. No disk, order submission, account or payment API.
final class DemoCart extends ChangeNotifier {
  DemoCart({required bool english})
    : _items = [
        DemoLine(
          'pizza:medium:classic:',
          english ? 'Medium • Classic crust' : 'وسط • عجينة تقليدية',
          22,
          1,
          pizza: true,
        ),
        DemoLine(
          'burger',
          english ? 'Beef • Fries' : 'لحم بقر • بطاطا',
          25,
          1,
          pizza: false,
        ),
      ];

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
          configuration.description,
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
