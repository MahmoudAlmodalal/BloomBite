import 'package:flutter/foundation.dart';

typedef PizzaConfiguration = ({
  String key,
  String descriptionAr,
  String descriptionEn,
  int unitPrice,
  int quantity,
});

enum DemoDish {
  burger(
    'برجر كلاسيك',
    'Classic Burger',
    'assets/figma/home/popular-burger.jpg',
    25,
  ),
  pasta(
    'باستا بولونيز',
    'Pasta Bolognese',
    'assets/figma/home/popular-pasta.jpg',
    32,
  ),
  pizza(
    'بيتزا مارغريتا',
    'Margherita Pizza',
    'assets/figma/search/napoli.jpg',
    22,
  );

  const DemoDish(this.ar, this.en, this.photo, this.price);
  final String ar, en, photo;
  final int price;
  String label({required bool english}) => english ? en : ar;
  bool get fromItaliano => this != burger;
}

PizzaConfiguration get defaultDemoMargherita => (
  key: 'pizza:medium:classic:',
  descriptionAr: 'وسط • عجينة تقليدية',
  descriptionEn: 'Medium • Classic crust',
  unitPrice: DemoDish.pizza.price,
  quantity: 1,
);

final class DemoLine {
  const DemoLine(
    this.id,
    this.descriptionAr,
    this.descriptionEn,
    this.price,
    this.quantity, {
    required this.dish,
  });
  final String id, descriptionAr, descriptionEn;
  final int price, quantity;
  final DemoDish dish;
  String description({required bool english}) =>
      english ? descriptionEn : descriptionAr;
  int get extended => price * quantity;
  DemoLine withQuantity(int value) =>
      DemoLine(id, descriptionAr, descriptionEn, price, value, dish: dish);
}

/// Session-only Figma cart. No disk, order submission, account or payment API.
final class DemoCart extends ChangeNotifier {
  DemoCart()
    : _items = [_pizzaLine(defaultDemoMargherita), _quickLine(DemoDish.burger)];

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

  static DemoLine _quickLine(DemoDish dish) => switch (dish) {
    DemoDish.burger => DemoLine(
      'burger',
      'لحم بقر • بطاطا',
      'Beef • Fries',
      dish.price,
      1,
      dish: DemoDish.burger,
    ),
    DemoDish.pasta => DemoLine(
      'pasta',
      'صلصة بولونيز',
      'Bolognese sauce',
      dish.price,
      1,
      dish: DemoDish.pasta,
    ),
    DemoDish.pizza => throw ArgumentError.value(dish, 'dish', 'Use addPizza'),
  };

  void addPopular(DemoDish dish) {
    final line = _quickLine(dish);
    if (_items.any((item) => item.id == line.id)) {
      change(line.id, 1);
      return;
    }
    _items = [..._items, line];
    notifyListeners();
  }

  static DemoLine _pizzaLine(PizzaConfiguration configuration) => DemoLine(
    configuration.key,
    configuration.descriptionAr,
    configuration.descriptionEn,
    configuration.unitPrice,
    configuration.quantity,
    dish: DemoDish.pizza,
  );

  void addPizza(PizzaConfiguration configuration) {
    if (configuration.quantity < 1 || configuration.unitPrice < 1) return;
    if (_items.any((item) => item.id == configuration.key)) {
      change(configuration.key, configuration.quantity);
    } else {
      _items = [_pizzaLine(configuration), ..._items];
      notifyListeners();
    }
  }
}
