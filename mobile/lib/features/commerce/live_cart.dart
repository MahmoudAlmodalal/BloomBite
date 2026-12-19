import 'dart:async';
import 'dart:convert';
import 'dart:math';

import 'package:flutter/foundation.dart';

import '../catalog/catalog_repository.dart';
import '../identity/customer_session.dart';

class IncompatibleCartException implements Exception {
  const IncompatibleCartException({
    required this.currentRestaurantId,
    required this.incomingRestaurantId,
  });

  final String currentRestaurantId;
  final String incomingRestaurantId;
}

class CartQuantityBoundException implements Exception {
  const CartQuantityBoundException();
}

enum _MutationKind { regular, importGuest, mergeGuest, replaceWithGuest }

class _PendingMutation {
  const _PendingMutation({
    required this.revision,
    required this.mutationId,
    required this.lines,
    required this.kind,
  });

  final int revision;
  final String mutationId;
  final List<Map<String, dynamic>> lines;
  final _MutationKind kind;

  Map<String, dynamic> toBody() => {
    'revision': revision,
    'mutation_id': mutationId,
    'lines': lines,
  };
}

List<Map<String, String>> _normalizeSelections(
  List<Map<String, String>> selections,
) {
  final normalized = selections
      .map(
        (s) => {
          'group_id': s['group_id'] ?? '',
          'choice_id': s['choice_id'] ?? '',
        },
      )
      .toList();
  normalized.sort((a, b) {
    final g = a['group_id']!.compareTo(b['group_id']!);
    return g != 0 ? g : a['choice_id']!.compareTo(b['choice_id']!);
  });
  return normalized;
}

class CartLine {
  CartLine(
    this.restaurantId,
    this.itemId,
    this.name,
    this.quantity,
    this.selections,
    this.choiceNames,
    this.price, {
    this.restaurantSlug = '',
  });

  final String restaurantId, itemId, restaurantSlug;
  final LocalizedText name;
  final int quantity;
  final List<Map<String, String>> selections;
  final List<LocalizedText> choiceNames;
  final Price price;

  String get key => configuration(restaurantId, itemId, selections);

  Map<String, dynamic> toPayload() => {
    'restaurant_id': restaurantId,
    'item_id': itemId,
    'quantity': quantity,
    'selections': _normalizeSelections(selections),
  };

  factory CartLine.fromJson(Map<String, dynamic> json) {
    final restaurantId = json['restaurant_id'];
    final itemId = json['item_id'];
    final quantity = json['quantity'];
    final rawSlug = json['restaurant_slug'];
    final rawName = json['name'];
    final rawSelections = json['selections'];
    final rawChoiceNames = json['choice_names'];
    final currency = json['currency'];
    final amount = json['amount'];
    if (restaurantId is! String ||
        restaurantId.trim().isEmpty ||
        itemId is! String ||
        itemId.trim().isEmpty ||
        quantity is! int ||
        quantity < 1 ||
        quantity > 99 ||
        rawName is! Map<String, dynamic> ||
        rawSelections is! List ||
        rawChoiceNames is! List) {
      throw const FormatException('Invalid cart line');
    }
    final nameAr = rawName['ar'];
    final nameEn = rawName['en'];
    if (nameAr is! String ||
        nameAr.trim().isEmpty ||
        nameEn is! String ||
        nameEn.trim().isEmpty) {
      throw const FormatException('Invalid cart line name');
    }
    final selections = <Map<String, String>>[];
    for (final entry in rawSelections) {
      if (entry is! Map<String, dynamic>) {
        throw const FormatException('Invalid cart selection');
      }
      final groupId = entry['group_id'];
      final choiceId = entry['choice_id'];
      if (groupId is! String ||
          groupId.trim().isEmpty ||
          choiceId is! String ||
          choiceId.trim().isEmpty) {
        throw const FormatException('Invalid cart selection ids');
      }
      selections.add({'group_id': groupId, 'choice_id': choiceId});
    }
    final choiceNames = <LocalizedText>[];
    for (final entry in rawChoiceNames) {
      if (entry is! Map<String, dynamic>) {
        throw const FormatException('Invalid choice name');
      }
      final ar = entry['ar'];
      final en = entry['en'];
      if (ar is! String ||
          ar.trim().isEmpty ||
          en is! String ||
          en.trim().isEmpty) {
        throw const FormatException('Invalid choice name text');
      }
      choiceNames.add(LocalizedText(ar: ar, en: en));
    }
    return CartLine(
      restaurantId,
      itemId,
      LocalizedText(ar: nameAr, en: nameEn),
      quantity,
      _normalizeSelections(selections),
      choiceNames,
      Price.fromJson({'amount': amount, 'currency': currency}),
      restaurantSlug: rawSlug is String ? rawSlug : '',
    );
  }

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
  LiveCart(this.repository, {this.session})
    : _lastUserId = session?.user?.id,
      _wasCustomer = session?.hasCustomerAccess == true {
    session?.addListener(_onSessionChanged);
  }

  final CatalogRepository repository;
  final CustomerSession? session;

  List<CartLine> _guestLines = [];
  List<CartLine> _serverLines = [];
  int _revision = 0;
  bool _loaded = false;
  bool _loading = false;
  bool _busy = false;
  bool _hasConflict = false;
  bool _reconciliationNeeded = false;
  String? _errorCode;
  String? _pendingImportId;
  _PendingMutation? _pendingMutation;

  int? _lastUserId;
  bool _wasCustomer;
  int _sessionEpoch = 0;
  int _mutationCounter = 0;
  bool _disposed = false;

  bool get isSignedIn => session?.hasCustomerAccess == true;
  List<CartLine> get lines =>
      List.unmodifiable(isSignedIn ? _serverLines : _guestLines);
  List<CartLine> get guestLines => List.unmodifiable(_guestLines);
  List<CartLine> get savedLines => List.unmodifiable(_serverLines);
  int get revision => _revision;
  bool get loaded => _loaded;
  bool get loading => _loading;
  bool get busy => _busy;
  bool get hasConflict => _hasConflict;
  bool get staleError => _errorCode == 'stale_cart' || _errorCode == 'retry';
  String? get errorCode => _errorCode;
  bool get hasPendingMutation => _pendingMutation != null;
  String? get pendingMutationId =>
      _pendingMutation?.mutationId ?? _pendingImportId;
  bool get reconciliationNeeded => _reconciliationNeeded;
  bool get canMergeGuest =>
      _reconciliationNeeded &&
      _guestLines.isNotEmpty &&
      _serverLines.isNotEmpty &&
      _sameRestaurantAndCurrency(_serverLines, _guestLines);
  int get guestSubtotal => _guestLines.fold(0, (sum, l) => sum + l.price.cents);
  int get savedSubtotal =>
      _serverLines.fold(0, (sum, l) => sum + l.price.cents);
  int get count => lines.fold(0, (sum, l) => sum + l.quantity);
  int get subtotal => lines.fold(0, (sum, l) => sum + l.price.cents);

  bool wouldReplaceRestaurant(String restaurantId, String currency) {
    final current = isSignedIn ? _serverLines : _guestLines;
    return current.isNotEmpty &&
        (current.first.restaurantId != restaurantId ||
            current.first.price.currency != currency);
  }

  static bool _sameRestaurantAndCurrency(List<CartLine> a, List<CartLine> b) {
    if (a.isEmpty || b.isEmpty) return false;
    return a.first.restaurantId == b.first.restaurantId &&
        a.first.price.currency == b.first.price.currency;
  }

  static final Random _random = Random.secure();

  String _nextMutationId() {
    final bytes = List<int>.generate(12, (_) => _random.nextInt(256));
    final hex = bytes.map((b) => b.toRadixString(16).padLeft(2, '0')).join();
    return 'm_${++_mutationCounter}_${DateTime.now().microsecondsSinceEpoch}_$hex';
  }

  bool _matchesPending(_MutationKind kind, List<Map<String, dynamic>> lines) {
    final pending = _pendingMutation;
    return pending != null &&
        pending.kind == kind &&
        pending.revision == _revision &&
        jsonEncode(pending.lines) == jsonEncode(lines);
  }

  void _notify() {
    if (!_disposed) notifyListeners();
  }

  void _clearPrivateState({bool clearGuest = false}) {
    _sessionEpoch++;
    _serverLines = [];
    if (clearGuest) {
      _guestLines = [];
    }
    _revision = 0;
    _loaded = false;
    _loading = false;
    _busy = false;
    _hasConflict = false;
    _reconciliationNeeded = false;
    _errorCode = null;
    _pendingImportId = null;
    _pendingMutation = null;
  }

  void _onSessionChanged() {
    if (_disposed) return;
    final nowCustomer = session?.hasCustomerAccess == true;
    final nowUserId = session?.user?.id;
    final switchedUser = _lastUserId != null && nowUserId != _lastUserId;
    if (!nowCustomer || switchedUser) {
      final wasSignedIn = _wasCustomer || _lastUserId != null;
      _clearPrivateState(clearGuest: wasSignedIn);
      _notify();
    }
    final becameCustomer = nowCustomer && (!_wasCustomer || switchedUser);
    _lastUserId = nowUserId;
    _wasCustomer = nowCustomer;
    if (becameCustomer) {
      // Preserve _guestLines until server reconciliation finishes (guest -> customer sign-in).
      unawaited(loadServer().catchError((Object _) {}));
    }
  }

  (int, List<CartLine>) _parseSnapshot(Map<String, dynamic> data) {
    final rev = data['revision'];
    final rawLines = data['lines'];
    if (rev is! int || rev < 0 || rawLines is! List) {
      throw const FormatException('Invalid cart snapshot');
    }
    final parsed = <CartLine>[];
    for (final entry in rawLines) {
      if (entry is! Map<String, dynamic>) {
        throw const FormatException('Invalid cart line entry');
      }
      parsed.add(CartLine.fromJson(entry));
    }
    if (parsed.isNotEmpty) {
      final restaurantId = parsed.first.restaurantId;
      final currency = parsed.first.price.currency;
      for (final line in parsed) {
        if (line.restaurantId != restaurantId ||
            line.price.currency != currency) {
          throw const FormatException('Mixed restaurant or currency cart');
        }
      }
    }
    return (rev, parsed);
  }

  Future<void> loadServer({bool autoImport = true}) async {
    final activeSession = session;
    if (activeSession == null || !activeSession.hasCustomerAccess) return;
    final epoch = _sessionEpoch;
    _loading = true;
    _notify();
    try {
      final data = await activeSession.customerRequest('account/cart');
      if (_disposed || epoch != _sessionEpoch) return;
      final (rev, parsed) = _parseSnapshot(data);
      _revision = rev;
      _serverLines = parsed;
      _loaded = true;
      _hasConflict = false;
      _errorCode = null;
      _loading = false;

      if (_serverLines.isEmpty && _guestLines.isNotEmpty && autoImport) {
        final mutationId = _pendingImportId ??= _nextMutationId();
        final payload = _guestLines.map((l) => l.toPayload()).toList();
        await _sendMutation(
          _PendingMutation(
            revision: _revision,
            mutationId: mutationId,
            lines: payload,
            kind: _MutationKind.importGuest,
          ),
          epoch: epoch,
        );
        return;
      }

      if (_serverLines.isNotEmpty && _guestLines.isNotEmpty) {
        _reconciliationNeeded = true;
      } else {
        _reconciliationNeeded = false;
      }
      _notify();
    } on AccountError catch (e) {
      if (_disposed || epoch != _sessionEpoch) return;
      _loading = false;
      _errorCode = e.code;
      _hasConflict = e.code == 'stale_cart' || e.code == 'retry';
      _notify();
      rethrow;
    } on Exception {
      if (_disposed || epoch != _sessionEpoch) return;
      _loading = false;
      _errorCode = 'network';
      _notify();
      rethrow;
    }
  }

  Future<void> reloadServer() async {
    final previousKind = _pendingMutation?.kind;
    _hasConflict = false;
    _errorCode = null;
    await loadServer(autoImport: false);
    if (_disposed || !isSignedIn) return;
    if (previousKind == _MutationKind.importGuest && _guestLines.isNotEmpty) {
      if (_serverLines.isNotEmpty) {
        // Server now has items from another device; switch to explicit review.
        _pendingMutation = null;
        _pendingImportId = null;
        _reconciliationNeeded = true;
        _notify();
      } else {
        // Server is still empty; re-run auto-import at the fresh revision.
        _pendingMutation = null;
        final mutationId = _pendingImportId ??= _nextMutationId();
        await _sendMutation(
          _PendingMutation(
            revision: _revision,
            mutationId: mutationId,
            lines: _guestLines.map((l) => l.toPayload()).toList(),
            kind: _MutationKind.importGuest,
          ),
          epoch: _sessionEpoch,
        );
      }
    } else if ((previousKind == _MutationKind.mergeGuest ||
            previousKind == _MutationKind.replaceWithGuest) &&
        _guestLines.isNotEmpty) {
      _pendingMutation = null;
      _reconciliationNeeded = _serverLines.isNotEmpty;
      _notify();
    } else {
      _pendingMutation = null;
      _notify();
    }
  }

  Future<void> _sendMutation(
    _PendingMutation pending, {
    required int epoch,
  }) async {
    final activeSession = session!;
    _pendingMutation = pending;
    _busy = true;
    _errorCode = null;
    _hasConflict = false;
    _notify();
    try {
      final data = await activeSession.customerRequest(
        'account/cart',
        data: pending.toBody(),
      );
      if (_disposed || epoch != _sessionEpoch) return;
      final (rev, parsed) = _parseSnapshot(data);
      _revision = rev;
      _serverLines = parsed;
      _loaded = true;
      _pendingMutation = null;
      _hasConflict = false;
      _errorCode = null;
      if (pending.kind == _MutationKind.importGuest ||
          pending.kind == _MutationKind.mergeGuest ||
          pending.kind == _MutationKind.replaceWithGuest) {
        _guestLines = [];
        _pendingImportId = null;
        _reconciliationNeeded = false;
      }
      _busy = false;
      _notify();
    } on AccountError catch (e) {
      if (_disposed || epoch != _sessionEpoch) return;
      _busy = false;
      _errorCode = e.code;
      _hasConflict = e.code == 'stale_cart' || e.code == 'retry';
      if (e.code == 'invalid_cart') {
        _pendingMutation = null;
      }
      _notify();
      rethrow;
    } on Exception {
      if (_disposed || epoch != _sessionEpoch) return;
      _busy = false;
      _errorCode = 'network';
      _notify();
      rethrow;
    }
  }

  Future<void> retryPendingMutation() async {
    final pending = _pendingMutation;
    if (!isSignedIn || pending == null) return;
    await _sendMutation(pending, epoch: _sessionEpoch);
  }

  (List<Map<String, String>>, List<LocalizedText>, int) _extractSelections(
    Product product,
    Map<String, Set<ProductChoice>> selected,
  ) {
    final selections = <Map<String, String>>[];
    final names = <LocalizedText>[];
    int unit = product.dish.price.cents;
    for (final group in product.groups) {
      for (final choice in selected[group.id] ?? const <ProductChoice>{}) {
        selections.add({'group_id': group.id, 'choice_id': choice.id});
        names.add(choice.name);
        unit += choice.delta;
      }
    }
    return (_normalizeSelections(selections), names, unit);
  }

  Future<CartLine> _validatedLine(
    String restaurantId,
    Product product,
    Map<String, Set<ProductChoice>> selected,
    int quantity,
  ) async {
    final dish = product.dish;
    if (quantity < 1 || quantity > 99) {
      throw const CartQuantityBoundException();
    }
    final (selections, names, unit) = _extractSelections(product, selected);
    final current = await repository.getProduct(restaurantId, dish.id);
    if (current.revision != product.revision ||
        !current.open ||
        current.paused ||
        !current.inStock) {
      throw const FormatException();
    }
    final total = await repository.calculate(
      restaurantId,
      dish.id,
      quantity,
      selections,
    );
    if (total.currency != dish.price.currency ||
        total.cents != unit * quantity) {
      throw const FormatException();
    }
    return CartLine(
      restaurantId,
      dish.id,
      dish.name,
      quantity,
      selections,
      names,
      total,
    );
  }

  Future<void> add(
    String restaurantId,
    Product product,
    Map<String, Set<ProductChoice>> selected,
    int quantity,
  ) async {
    final dish = product.dish;
    final signedIn = isSignedIn;
    final epoch = _sessionEpoch;
    final before = signedIn ? _serverLines : _guestLines;
    if (before.isNotEmpty &&
        (before.first.restaurantId != restaurantId ||
            before.first.price.currency != dish.price.currency)) {
      throw IncompatibleCartException(
        currentRestaurantId: before.first.restaurantId,
        incomingRestaurantId: restaurantId,
      );
    }
    final (selections, names, unit) = _extractSelections(product, selected);
    final key = CartLine.configuration(restaurantId, dish.id, selections);
    final index = before.indexWhere((line) => line.key == key);
    final combined = quantity + (index < 0 ? 0 : before[index].quantity);
    if (combined < 1 || combined > 99) throw const CartQuantityBoundException();
    final current = await repository.getProduct(restaurantId, dish.id);
    if (current.revision != product.revision ||
        !current.open ||
        current.paused ||
        !current.inStock) {
      throw const FormatException();
    }
    final total = await repository.calculate(
      restaurantId,
      dish.id,
      combined,
      selections,
    );
    if (_disposed ||
        epoch != _sessionEpoch ||
        signedIn != isSignedIn ||
        !identical(before, signedIn ? _serverLines : _guestLines) ||
        total.currency != dish.price.currency ||
        total.cents != unit * combined) {
      throw const FormatException();
    }
    final line = CartLine(
      restaurantId,
      dish.id,
      dish.name,
      combined,
      selections,
      names,
      total,
    );
    final next = [...before];
    if (index < 0) {
      next.add(line);
    } else {
      next[index] = line;
    }
    if (signedIn) {
      await _sendMutation(
        _PendingMutation(
          revision: _revision,
          mutationId: _nextMutationId(),
          lines: next.map((l) => l.toPayload()).toList(),
          kind: _MutationKind.regular,
        ),
        epoch: epoch,
      );
    } else {
      _guestLines = next;
      _notify();
    }
  }

  Future<void> replaceWith(
    String restaurantId,
    Product product,
    Map<String, Set<ProductChoice>> selected,
    int quantity,
  ) async {
    final signedIn = isSignedIn;
    final epoch = _sessionEpoch;
    final before = signedIn ? _serverLines : _guestLines;
    final line = await _validatedLine(
      restaurantId,
      product,
      selected,
      quantity,
    );
    if (_disposed ||
        epoch != _sessionEpoch ||
        signedIn != isSignedIn ||
        !identical(before, signedIn ? _serverLines : _guestLines)) {
      throw const FormatException();
    }
    if (signedIn) {
      await _sendMutation(
        _PendingMutation(
          revision: _revision,
          mutationId: _nextMutationId(),
          lines: [line.toPayload()],
          kind: _MutationKind.regular,
        ),
        epoch: epoch,
      );
    } else {
      _guestLines = [line];
      _notify();
    }
  }

  Future<void> updateQuantity(CartLine target, int nextQuantity) async {
    if (nextQuantity < 1 || nextQuantity > 99) {
      _errorCode = 'quantity_limit';
      _notify();
      throw const CartQuantityBoundException();
    }
    final signedIn = isSignedIn;
    final epoch = _sessionEpoch;
    final before = signedIn ? _serverLines : _guestLines;
    final index = before.indexWhere((line) => line.key == target.key);
    if (index < 0) throw const FormatException();
    final Price total;
    try {
      total = await repository.calculate(
        target.restaurantId,
        target.itemId,
        nextQuantity,
        target.selections,
      );
    } on Exception {
      if (!_disposed && epoch == _sessionEpoch) {
        _errorCode = 'calculate_failed';
        _notify();
      }
      rethrow;
    }
    if (_disposed ||
        epoch != _sessionEpoch ||
        signedIn != isSignedIn ||
        !identical(before, signedIn ? _serverLines : _guestLines) ||
        total.currency != target.price.currency) {
      if (!_disposed && epoch == _sessionEpoch) {
        _errorCode = 'calculate_failed';
        _notify();
      }
      throw const FormatException();
    }
    final next = [...before];
    next[index] = CartLine(
      target.restaurantId,
      target.itemId,
      target.name,
      nextQuantity,
      target.selections,
      target.choiceNames,
      total,
      restaurantSlug: target.restaurantSlug,
    );
    if (signedIn) {
      await _sendMutation(
        _PendingMutation(
          revision: _revision,
          mutationId: _nextMutationId(),
          lines: next.map((l) => l.toPayload()).toList(),
          kind: _MutationKind.regular,
        ),
        epoch: epoch,
      );
    } else {
      _guestLines = next;
      _errorCode = null;
      _notify();
    }
  }

  Future<void> remove(CartLine target) async {
    final signedIn = isSignedIn;
    final epoch = _sessionEpoch;
    final before = signedIn ? _serverLines : _guestLines;
    final index = before.indexWhere((line) => line.key == target.key);
    if (index < 0) return;
    final next = [...before]..removeAt(index);
    if (signedIn) {
      await _sendMutation(
        _PendingMutation(
          revision: _revision,
          mutationId: _nextMutationId(),
          lines: next.map((l) => l.toPayload()).toList(),
          kind: _MutationKind.regular,
        ),
        epoch: epoch,
      );
    } else {
      _guestLines = next;
      _notify();
    }
  }

  Future<void> replaceLine(
    CartLine original,
    String restaurantId,
    Product product,
    Map<String, Set<ProductChoice>> selected,
    int quantity,
  ) async {
    final dish = product.dish;
    if (restaurantId != original.restaurantId ||
        dish.price.currency != original.price.currency) {
      throw IncompatibleCartException(
        currentRestaurantId: original.restaurantId,
        incomingRestaurantId: restaurantId,
      );
    }
    final signedIn = isSignedIn;
    final epoch = _sessionEpoch;
    final before = signedIn ? _serverLines : _guestLines;
    final origIndex = before.indexWhere((l) => l.key == original.key);
    if (origIndex < 0) throw const FormatException();
    final (selections, names, unit) = _extractSelections(product, selected);
    final newKey = CartLine.configuration(restaurantId, dish.id, selections);
    final mergeIndex = before.indexWhere((l) => l.key == newKey);
    final merging = mergeIndex >= 0 && mergeIndex != origIndex;
    final targetQty = merging ? before[mergeIndex].quantity + quantity : quantity;
    if (targetQty < 1 || targetQty > 99) {
      throw const CartQuantityBoundException();
    }
    final current = await repository.getProduct(restaurantId, dish.id);
    if (current.revision != product.revision ||
        !current.open ||
        current.paused ||
        !current.inStock) {
      throw const FormatException();
    }
    final total = await repository.calculate(
      restaurantId,
      dish.id,
      targetQty,
      selections,
    );
    if (_disposed ||
        epoch != _sessionEpoch ||
        signedIn != isSignedIn ||
        !identical(before, signedIn ? _serverLines : _guestLines) ||
        total.currency != dish.price.currency ||
        total.cents != unit * targetQty) {
      throw const FormatException();
    }
    final updated = CartLine(
      restaurantId,
      dish.id,
      dish.name,
      targetQty,
      selections,
      names,
      total,
      restaurantSlug: original.restaurantSlug,
    );
    final next = [...before];
    if (merging) {
      next[mergeIndex] = updated;
      next.removeAt(origIndex);
    } else {
      next[origIndex] = updated;
    }
    if (signedIn) {
      await _sendMutation(
        _PendingMutation(
          revision: _revision,
          mutationId: _nextMutationId(),
          lines: next.map((l) => l.toPayload()).toList(),
          kind: _MutationKind.regular,
        ),
        epoch: epoch,
      );
    } else {
      _guestLines = next;
      _notify();
    }
  }

  Future<void> mergeGuestCart() async {
    if (!isSignedIn ||
        _guestLines.isEmpty ||
        _serverLines.isEmpty ||
        !_sameRestaurantAndCurrency(_serverLines, _guestLines)) {
      throw IncompatibleCartException(
        currentRestaurantId: _serverLines.isEmpty
            ? ''
            : _serverLines.first.restaurantId,
        incomingRestaurantId: _guestLines.isEmpty
            ? ''
            : _guestLines.first.restaurantId,
      );
    }
    final merged = <String, Map<String, dynamic>>{};
    for (final line in _serverLines) {
      merged[line.key] = line.toPayload();
    }
    for (final line in _guestLines) {
      final existing = merged[line.key];
      if (existing != null) {
        final combined = (existing['quantity'] as int) + line.quantity;
        if (combined > 99) {
          _errorCode = 'quantity_limit';
          _notify();
          throw const CartQuantityBoundException();
        }
        existing['quantity'] = combined;
      } else {
        merged[line.key] = line.toPayload();
      }
    }
    final mergedPayload = merged.values.toList();
    final reuseId = _matchesPending(_MutationKind.mergeGuest, mergedPayload)
        ? _pendingMutation!.mutationId
        : _nextMutationId();
    await _sendMutation(
      _PendingMutation(
        revision: _revision,
        mutationId: reuseId,
        lines: mergedPayload,
        kind: _MutationKind.mergeGuest,
      ),
      epoch: _sessionEpoch,
    );
  }

  void keepSavedCart() {
    _guestLines = [];
    _pendingImportId = null;
    _pendingMutation = null;
    _reconciliationNeeded = false;
    _hasConflict = false;
    _errorCode = null;
    _notify();
  }

  Future<void> replaceWithGuestCart() async {
    if (!isSignedIn || _guestLines.isEmpty) return;
    final guestPayload = _guestLines.map((l) => l.toPayload()).toList();
    final reuseId = _matchesPending(
      _MutationKind.replaceWithGuest,
      guestPayload,
    )
        ? _pendingMutation!.mutationId
        : _nextMutationId();
    await _sendMutation(
      _PendingMutation(
        revision: _revision,
        mutationId: reuseId,
        lines: guestPayload,
        kind: _MutationKind.replaceWithGuest,
      ),
      epoch: _sessionEpoch,
    );
  }

  @override
  void dispose() {
    _disposed = true;
    session?.removeListener(_onSessionChanged);
    super.dispose();
  }
}
