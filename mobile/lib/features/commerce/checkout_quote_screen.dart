import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../delivery/destination.dart';
import '../identity/customer_session.dart';
import '../orders/live_orders.dart';
import '../orders/live_receipt_screen.dart';
import '../orders/payment_controls.dart';
import '../promotions/coupon_copy.dart';

enum _PaymentMethod {
  cash('cash_on_delivery', 'الدفع نقدًا عند الاستلام', 'Cash on delivery'),
  electronic(
    'electronic',
    'الدفع الإلكتروني (بانتظار الدفع)',
    'Electronic (awaiting payment)',
  ),
  applePay('apple_pay', 'Apple Pay', 'Apple Pay');

  const _PaymentMethod(this.id, this.ar, this.en);

  final String id;
  final String ar;
  final String en;
}

class CheckoutQuoteScreen extends StatefulWidget {
  const CheckoutQuoteScreen({
    super.key,
    required this.session,
    required this.restaurantId,
    required this.revision,
  });

  final CustomerSession session;
  final String restaurantId;
  final int revision;

  @override
  State<CheckoutQuoteScreen> createState() => _CheckoutQuoteScreenState();
}

class _CheckoutQuoteScreenState extends State<CheckoutQuoteScreen> {
  List<DeliveryDestination> _addresses = const [];
  DeliveryDestination? _selectedAddress;
  AccountData? _quote;
  bool _loading = true;
  bool _reviewing = false;
  bool _placing = false;
  bool _networkError = false;
  String? _errorCode;
  AccountData? _errorDetails;
  List<String> _noticeReasons = const [];
  List<_PaymentMethod> _paymentMethods = const [];
  _PaymentMethod? _paymentMethod;
  List<SavedPaymentMethod>? _saved;
  String? _savedId;
  bool _save = false;
  final TextEditingController _notesController = TextEditingController();
  final TextEditingController _couponController = TextEditingController();
  String? _appliedCoupon;
  late LiveOrdersRepository _ordersRepository;
  int _requestSeq = 0;
  late int _cartRevision;
  Timer? _expiryTimer;
  bool _clientExpired = false;

  @override
  void initState() {
    super.initState();
    _cartRevision = widget.revision;
    _ordersRepository = LiveOrdersRepository(widget.session);
    _loadAddressesAndQuote();
  }

  @override
  void didUpdateWidget(CheckoutQuoteScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.revision != widget.revision ||
        oldWidget.restaurantId != widget.restaurantId ||
        oldWidget.session != widget.session) {
      if (oldWidget.session != widget.session) {
        _ordersRepository = LiveOrdersRepository(widget.session);
      }
      _cartRevision = widget.revision;
      _loadAddressesAndQuote();
    }
  }

  @override
  void dispose() {
    _expiryTimer?.cancel();
    _notesController.dispose();
    _couponController.dispose();
    super.dispose();
  }

  void _scheduleExpiryTimer(AccountData? quote) {
    _expiryTimer?.cancel();
    _expiryTimer = null;
    final raw = quote?['expires_at'];
    final expiresAt = raw is String ? DateTime.tryParse(raw)?.toUtc() : null;
    if (expiresAt == null) {
      _clientExpired = false;
      return;
    }
    final remaining = expiresAt.difference(DateTime.now().toUtc());
    if (remaining <= Duration.zero) {
      _clientExpired = true;
      return;
    }
    _clientExpired = false;
    _expiryTimer = Timer(remaining, () {
      if (!mounted) return;
      setState(() => _clientExpired = true);
    });
  }

  bool _isQuoteTimestampExpired(AccountData? quote) {
    final raw = quote?['expires_at'];
    final expiresAt = raw is String ? DateTime.tryParse(raw)?.toUtc() : null;
    return expiresAt != null && !expiresAt.isAfter(DateTime.now().toUtc());
  }

  Future<void> _loadAddressesAndQuote() async {
    final seq = ++_requestSeq;
    setState(() {
      _loading = true;
      _reviewing = false;
      _networkError = false;
      _errorCode = null;
      _errorDetails = null;
      _noticeReasons = const [];
    });
    try {
      final rows = await widget.session.addresses();
      if (!mounted || seq != _requestSeq) return;
      final preferredId = _selectedAddress?.id ?? widget.session.destination.value?.id;
      final next = rows.where((row) => row.id == preferredId).firstOrNull ??
          rows.where((row) => row.isDefault).firstOrNull ??
          rows.firstOrNull;
      setState(() {
        _addresses = rows;
        _selectedAddress = next;
      });
      if (next == null) {
        setState(() {
          _quote = null;
          _scheduleExpiryTimer(null);
          _loading = false;
        });
        return;
      }
      await _fetchQuote(next, includePrevious: false, sequence: seq);
    } on AccountError catch (error) {
      if (!mounted || seq != _requestSeq) return;
      setState(() {
        _quote = null;
        _scheduleExpiryTimer(null);
        _errorCode = error.code;
        _errorDetails = error.details;
        _noticeReasons = _readReasons(error.details);
        _loading = false;
      });
    } catch (_) {
      if (!mounted || seq != _requestSeq) return;
      setState(() {
        _networkError = true;
        _loading = false;
      });
    }
  }

  Future<void> _fetchQuote(
    DeliveryDestination address, {
    bool includePrevious = true,
    int? sequence,
  }) async {
    final seq = sequence ?? ++_requestSeq;
    final previousQuoteId = includePrevious
        ? (_quote?['quote_id'] as String?)
        : null;
    setState(() {
      _selectedAddress = address;
      _loading = true;
      _reviewing = false;
      _networkError = false;
      _errorCode = null;
      _errorDetails = null;
      _noticeReasons = const [];
    });

    final payload = <String, dynamic>{
      'revision': _cartRevision,
      'address_id': address.id,
      'address_revision': address.revision,
    };
    if (previousQuoteId != null && previousQuoteId.isNotEmpty) {
      payload['previous_quote_id'] = previousQuoteId;
    }
    final couponCode = _appliedCoupon;
    if (couponCode != null && couponCode.isNotEmpty) {
      payload['coupon_code'] = couponCode;
    }

    try {
      final data = await widget.session.customerRequest(
        'account/quote',
        data: payload,
      );
      if (!mounted || seq != _requestSeq) return;
      final reasons = _readReasons(data);
      setState(() {
        _quote = data;
        _scheduleExpiryTimer(data);
        _noticeReasons = reasons;
        _loading = false;
      });
    } on AccountError catch (error) {
      if (!mounted || seq != _requestSeq) return;
      setState(() {
        if (error.code != 'stale_cart') {
          _quote = null;
          _scheduleExpiryTimer(null);
        }
        _errorCode = error.code;
        _errorDetails = error.details;
        _noticeReasons = _readReasons(error.details);
        _loading = false;
      });
    } catch (_) {
      if (!mounted || seq != _requestSeq) return;
      setState(() {
        _networkError = true;
        _loading = false;
      });
    }
  }

  Future<void> _applyCoupon() async {
    final address = _selectedAddress;
    if (address == null || _loading || _reviewing || _placing) return;
    final trimmed = _couponController.text.trim();
    _appliedCoupon = trimmed.isEmpty ? null : trimmed;
    await _fetchQuote(address, includePrevious: _quote != null);
  }

  Future<void> _removeCoupon() async {
    final address = _selectedAddress;
    _couponController.clear();
    _appliedCoupon = null;
    if (address == null || _loading || _reviewing || _placing) {
      setState(() {});
      return;
    }
    await _fetchQuote(address, includePrevious: _quote != null);
  }

  Future<void> _refresh() async {
    if (_errorCode == 'stale_cart') {
      final seq = ++_requestSeq;
      setState(() {
        _loading = true;
        _reviewing = false;
        _networkError = false;
      });
      try {
        final cart = await widget.session.customerRequest('account/cart');
        if (!mounted || seq != _requestSeq) return;
        final nextRev = cart['revision'];
        if (nextRev is int && nextRev >= 0) {
          _cartRevision = nextRev;
        }
      } on AccountError catch (error) {
        if (!mounted || seq != _requestSeq) return;
        setState(() {
          _errorCode = error.code;
          _errorDetails = error.details;
          _noticeReasons = _readReasons(error.details);
          _loading = false;
        });
        return;
      } catch (_) {
        if (!mounted || seq != _requestSeq) return;
        setState(() {
          _networkError = true;
          _loading = false;
        });
        return;
      }
      final address = _selectedAddress;
      if (address == null) {
        await _loadAddressesAndQuote();
        return;
      }
      await _fetchQuote(address, includePrevious: _quote != null, sequence: seq);
      return;
    }
    final address = _selectedAddress;
    if (address == null ||
        const {'address_not_found', 'address_changed'}.contains(_errorCode)) {
      await _loadAddressesAndQuote();
      return;
    }
    await _fetchQuote(address, includePrevious: _quote != null);
  }

  Future<void> _reviewQuote() async {
    final quote = _quote;
    final quoteId = quote?['quote_id'] as String?;
    if (quote == null ||
        quoteId == null ||
        quoteId.isEmpty ||
        _loading ||
        _reviewing ||
        _hasShortfall ||
        _isReviewed ||
        _isExpired) {
      return;
    }
    if (_isQuoteTimestampExpired(quote)) {
      setState(() => _scheduleExpiryTimer(quote));
      return;
    }
    final seq = ++_requestSeq;
    setState(() {
      _reviewing = true;
      _networkError = false;
      _errorCode = null;
      _errorDetails = null;
    });
    try {
      final applePaySupported = await supportsApplePay();
      if (!mounted || seq != _requestSeq) return;
      final data = await widget.session.customerRequest(
        'account/quote/review',
        data: {
          'quote_id': quoteId,
          if (applePaySupported) 'apple_pay_route': 'ios',
        },
      );
      if (!mounted || seq != _requestSeq) return;
      final offered = data['payment_methods'];
      final applePay = applePaySupported && data['apple_pay_route'] == 'ios';
      List<SavedPaymentMethod>? saved;
      if (offered is List && offered.contains('electronic')) {
        try {
          saved = await SavedPaymentMethod.load(widget.session);
        } catch (_) {
          // Hosted collection remains available without saved instruments.
        }
        if (!mounted || seq != _requestSeq) return;
      }
      setState(() {
        _saved = saved;
        _savedId = null;
        _save = false;
        _paymentMethods = _PaymentMethod.values.where((method) {
          if (method == _PaymentMethod.applePay && !applePay) return false;
          return offered is List && offered.contains(method.id);
        }).toList();
        _paymentMethod = _paymentMethods.firstOrNull;
        _quote = data;
        _scheduleExpiryTimer(data);
        _noticeReasons = const [];
        _reviewing = false;
      });
    } on AccountError catch (error) {
      if (!mounted || seq != _requestSeq) return;
      final details = error.details;
      final reasons = _readReasons(details);
      setState(() {
        _errorCode = error.code;
        _errorDetails = details;
        _noticeReasons = reasons.isNotEmpty
            ? reasons
            : (error.code == 'quote_expired' ? const ['expired'] : const []);
        if (error.code == 'quote_stale') {
          final replacement = details?['replacement'];
          if (replacement is Map<String, dynamic>) {
            _quote = {...replacement, 'reviewed': false};
          } else {
            _quote = null;
          }
          _scheduleExpiryTimer(_quote);
        } else if (error.code == 'quote_expired') {
          _expiryTimer?.cancel();
          _expiryTimer = null;
          _clientExpired = true;
        } else if (error.code == 'minimum_not_met' && _quote != null) {
          _quote = {
            ..._quote!,
            if (details?['minimum_subtotal'] != null)
              'minimum_subtotal': details!['minimum_subtotal'],
            if (details?['shortfall'] != null)
              'shortfall': details!['shortfall'],
            'reviewed': false,
          };
        }
        _reviewing = false;
      });
    } catch (_) {
      if (!mounted || seq != _requestSeq) return;
      setState(() {
        _networkError = true;
        _reviewing = false;
      });
    }
  }

  bool get _isReviewed => _quote?['reviewed'] == true;

  bool get _isExpired => _clientExpired || _errorCode == 'quote_expired';

  String? get _shortfallAmount {
    final raw = _quote?['shortfall'] ?? _errorDetails?['shortfall'];
    return raw is String && _isPositiveAmount(raw) ? raw : null;
  }

  String? get _minimumSubtotal {
    final raw =
        _quote?['minimum_subtotal'] ?? _errorDetails?['minimum_subtotal'];
    return raw is String && raw.isNotEmpty ? raw : null;
  }

  bool get _hasShortfall => _shortfallAmount != null;

  Future<void> _placeOrder() async {
    final method = _paymentMethod;
    final quote = _quote;
    final quoteId = quote?['quote_id'] as String?;
    if (quote == null ||
        quoteId == null ||
        quoteId.isEmpty ||
        method == null ||
        !_canPlaceOrder) {
      return;
    }
    if (_isQuoteTimestampExpired(quote)) {
      setState(() => _scheduleExpiryTimer(quote));
      return;
    }
    final submissionKey = _ordersRepository.submissionKeyForQuote(quoteId);
    final rawNotes = _notesController.text;
    final notes = rawNotes.length > 500 ? rawNotes.substring(0, 500) : rawNotes;
    setState(() {
      _placing = true;
      _networkError = false;
      _errorCode = null;
      _errorDetails = null;
      _noticeReasons = const [];
    });
    try {
      final order = await _ordersRepository.placeOrder(
        quoteId: quoteId,
        paymentMethod: method.id,
        saveMethod: method == _PaymentMethod.electronic && _save,
        savedMethodId: method == _PaymentMethod.electronic ? _savedId : null,
        submissionKey: submissionKey,
        notes: notes,
      );
      _ordersRepository.clearSubmissionKey(quoteId);
      if (!mounted) return;
      setState(() => _placing = false);
      await Navigator.of(context).pushReplacement(
        MaterialPageRoute<void>(
          builder: (_) => LiveReceiptScreen(
            order: order,
            session: widget.session,
          ),
        ),
      );
    } on AccountError catch (error) {
      if (!mounted) return;
      final details = error.details;
      final reasons = _readReasons(details);
      if (error.code == 'retry') {
        setState(() {
          _networkError = true;
          _placing = false;
        });
        return;
      }
      if (error.code == 'idempotency_conflict') {
        _ordersRepository.clearSubmissionKey(quoteId);
      }
      setState(() {
        _errorCode = error.code;
        _errorDetails = details;
        _noticeReasons = reasons.isNotEmpty
            ? reasons
            : (error.code == 'quote_expired' ? const ['expired'] : const []);
        if (error.code == 'quote_stale') {
          final replacement = details?['replacement'];
          if (replacement is Map<String, dynamic>) {
            _quote = {...replacement, 'reviewed': false};
          } else if (_quote != null) {
            _quote = {..._quote!, 'reviewed': false};
          }
          _scheduleExpiryTimer(_quote);
        } else if (const {
              'cash_unavailable',
              'payment_unavailable',
            }.contains(error.code) &&
            _quote != null) {
          _quote = {..._quote!, 'reviewed': false};
        } else if (error.code == 'quote_expired') {
          _expiryTimer?.cancel();
          _expiryTimer = null;
          _clientExpired = true;
        }
        _placing = false;
      });
    } catch (_) {
      if (!mounted) return;
      // Preserve the exact submissionKey so tapping Place order retries safely.
      setState(() {
        _networkError = true;
        _placing = false;
      });
    }
  }

  bool get _canPlaceOrder =>
      _isReviewed &&
      _paymentMethods.contains(_paymentMethod) &&
      !_isExpired &&
      !_hasShortfall &&
      !_loading &&
      !_reviewing &&
      !_placing &&
      _quote != null;

  bool get _canReview {
    if (_loading ||
        _reviewing ||
        _placing ||
        _quote == null ||
        _hasShortfall ||
        _isReviewed ||
        _isExpired) {
      return false;
    }
    return !const {
      'quote_expired',
      'unsupported_destination',
      'empty_cart',
      'cart_unavailable',
      'address_not_found',
      'address_changed',
      'stale_cart',
      'currency_mismatch',
      'invalid_quote',
    }.contains(_errorCode);
  }

  @override
  Widget build(BuildContext context) {
    final colors = BloomColors.of(context);
    final quote = _quote;
    final currency = (quote?['currency'] as String?) ?? 'ILS';
    final showRetry = _networkError ||
        const {
          'empty_cart',
          'invalid_quote',
          'address_not_found',
          'address_changed',
          'stale_cart',
          'cart_unavailable',
          'currency_mismatch',
          'unsupported_destination',
          'quote_expired',
        }.contains(_errorCode);

    return Scaffold(
      appBar: AppBar(
        title: Text(bbCopy(context, 'عرض السعر', 'Checkout quote')),
      ),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(20),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
            if (_addresses.isNotEmpty) ...[
              _addressSelector(context, colors),
              const SizedBox(height: 12),
            ],
            if (_loading) ...[
              const LinearProgressIndicator(),
              const SizedBox(height: 12),
              Text(
                bbCopy(context, 'جارٍ حساب عرض السعر…', 'Calculating quote…'),
                style: bbText(15, colors.secondary),
              ),
            ] else if (_addresses.isEmpty &&
                _errorCode == null &&
                !_networkError) ...[
              Card.outlined(
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Text(
                    bbCopy(
                      context,
                      'لا توجد عناوين توصيل محفوظة. أضف عنوانًا لعرض السعر.',
                      'No saved delivery addresses. Add an address to get a quote.',
                    ),
                    style: bbText(15, colors.text),
                  ),
                ),
              ),
            ],
            if (_networkError) ...[
              const SizedBox(height: 8),
              _statusBanner(
                context,
                title: bbCopy(context, 'تعذّر الاتصال', 'Connection error'),
                body: _isReviewed
                    ? bbCopy(
                        context,
                        'تعذّر إرسال الطلب مؤقتًا. يمكنك الضغط على تأكيد الطلب لإعادة المحاولة بأمان.',
                        'Could not reach the server. Tap Place order to retry safely.',
                      )
                    : bbCopy(
                        context,
                        'تعذّر تحميل عرض السعر. تم الحفاظ على عنوانك المحدد ويمكنك المحاولة مجددًا.',
                        'Could not load the quote. Your selected address is preserved; please try again.',
                      ),
              ),
            ],
            if (_errorCode case final code?) ...[
              const SizedBox(height: 8),
              _statusBanner(
                context,
                title: _errorTitle(context, code),
                body: _errorBody(context, code),
                reasons: _noticeReasons,
              ),
            ] else if (_clientExpired && !_isReviewed) ...[
              const SizedBox(height: 8),
              _statusBanner(
                context,
                title: bbCopy(
                  context,
                  'انتهت صلاحية عرض السعر',
                  'Quote expired',
                ),
                body: bbCopy(
                  context,
                  'انتهت صلاحية عرض السعر. حدّث العرض للاطلاع على أحدث إجمالي.',
                  'Quote expired. Refresh to see the latest total.',
                ),
              ),
            ] else if (_noticeReasons.isNotEmpty && quote != null) ...[
              const SizedBox(height: 8),
              _statusBanner(
                context,
                title: bbCopy(context, 'تحديث عرض السعر', 'Quote updated'),
                body: bbCopy(
                  context,
                  'تغيّرت بعض التفاصيل منذ العرض السابق. راجع التفاصيل قبل المتابعة.',
                  'Some details changed since the previous quote. Review them before continuing.',
                ),
                reasons: _noticeReasons,
              ),
            ],
            if (_hasShortfall) ...[
              const SizedBox(height: 8),
              _statusBanner(
                context,
                title: bbCopy(
                  context,
                  'لم يكتمل الحد الأدنى للطلب',
                  'Minimum order not met',
                ),
                body: _minimumSubtotal != null
                    ? bbCopy(
                        context,
                        'أضف $_shortfallAmount $currency للوصول إلى الحد الأدنى $_minimumSubtotal $currency.',
                        'Add $_shortfallAmount $currency more to reach the minimum subtotal of $_minimumSubtotal $currency.',
                      )
                    : bbCopy(
                        context,
                        'ينقصك $_shortfallAmount $currency لبلوغ الحد الأدنى للطلب.',
                        'Shortfall: $_shortfallAmount $currency below the minimum order.',
                      ),
              ),
            ],
            if (quote != null) ...[
              const SizedBox(height: 12),
              _couponCard(context, colors, quote),
              const SizedBox(height: 12),
              _quoteSummaryCard(context, colors, quote, currency),
            ],
            if (_isReviewed) ...[
              const SizedBox(height: 12),
              Card.outlined(
                child: Padding(
                  padding: const EdgeInsets.all(14),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    spacing: 10,
                    children: [
                      Text(
                        bbCopy(context, 'تمت مراجعة السعر', 'Quote reviewed'),
                        style: bbText(16, colors.brandText, weight: 800),
                      ),
                      Text(
                        _paymentMethods.isEmpty
                            ? bbCopy(
                                context,
                                'لا توجد طرق دفع متاحة. حدّث عرض السعر للمحاولة مجددًا.',
                                'No payment methods available. Refresh your quote to try again.',
                              )
                            : bbCopy(
                                context,
                                'اختر طريقة الدفع وأضف أي ملاحظات قبل تأكيد الطلب.',
                                'Choose your payment method and add any notes before placing your order.',
                              ),
                        style: bbText(13, colors.secondary),
                      ),
                      if (_paymentMethods.isNotEmpty)
                        Wrap(
                          spacing: 8,
                          runSpacing: 8,
                          children: [
                            for (final method in _paymentMethods)
                              ChoiceChip(
                                label: Text(
                                  bbCopy(context, method.ar, method.en),
                                ),
                                selected: _paymentMethod == method,
                                onSelected: _placing
                                    ? null
                                    : (_) => setState(
                                        () => _paymentMethod = method,
                                      ),
                              ),
                          ],
                        ),
                      if (_paymentMethod == _PaymentMethod.electronic && _saved != null) ...[
                        for (final option in _saved!)
                          ChoiceChip(
                            label: Text(option.mask, textDirection: TextDirection.ltr),
                            selected: _savedId == option.id,
                            onSelected: _placing ? null : (selected) => setState(() {
                              _savedId = selected ? option.id : null;
                              _save = false;
                            }),
                          ),
                        if (_savedId == null)
                          CheckboxListTile(
                            value: _save,
                            onChanged: _placing ? null : (value) => setState(() => _save = value == true),
                            title: Text(bbCopy(context, 'حفظ طريقة الدفع هذه', 'Save this payment method')),
                          ),
                      ],
                      TextField(
                        key: const ValueKey('order-notes-field'),
                        controller: _notesController,
                        enabled: !_placing,
                        maxLength: 500,
                        maxLines: 2,
                        decoration: InputDecoration(
                          labelText: bbCopy(
                            context,
                            'ملاحظات الطلب (اختياري)',
                            'Order notes (optional)',
                          ),
                          border: const OutlineInputBorder(),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ],
            const SizedBox(height: 16),
            if (!_isReviewed)
              FilledButton(
                onPressed: _canReview ? _reviewQuote : null,
                child: Text(
                  _reviewing
                      ? bbCopy(context, 'جارٍ المراجعة…', 'Reviewing…')
                      : bbCopy(context, 'مراجعة عرض السعر', 'Review quote'),
                ),
              ),
            const SizedBox(height: 8),
            OutlinedButton(
              onPressed: _canPlaceOrder ? _placeOrder : null,
              child: Text(
                _placing
                    ? bbCopy(context, 'جارٍ الإرسال…', 'Placing order…')
                    : bbCopy(context, 'تأكيد الطلب', 'Place order'),
              ),
            ),
            const SizedBox(height: 8),
            OutlinedButton(
              onPressed: _loading || _reviewing || _placing ? null : _refresh,
              child: Text(
                showRetry
                    ? bbCopy(context, 'إعادة المحاولة', 'Retry')
                    : bbCopy(context, 'تحديث عرض السعر', 'Refresh quote'),
              ),
            ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _addressSelector(BuildContext context, BloomColors colors) {
    final selected = _selectedAddress;
    return Card.outlined(
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          spacing: 8,
          children: [
            Text(
              bbCopy(context, 'عنوان التوصيل', 'Delivery address'),
              style: bbText(16, colors.text, weight: 700),
            ),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                for (final row in _addresses)
                  ChoiceChip(
                    label: Text(row.name ?? row.address),
                    selected: row.id == selected?.id,
                    onSelected: (_loading ||
                            _reviewing ||
                            _placing ||
                            row.id == selected?.id)
                        ? null
                        : (_) => _fetchQuote(row, includePrevious: _quote != null),
                  ),
              ],
            ),
            if (selected != null) ...[
              Text(selected.address, style: bbText(14, colors.secondary)),
              if (selected.instructions.isNotEmpty)
                Text(
                  selected.instructions,
                  style: bbText(13, colors.muted),
                ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _statusBanner(
    BuildContext context, {
    required String title,
    required String body,
    List<String> reasons = const [],
  }) {
    final colors = BloomColors.of(context);
    return Card.outlined(
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Semantics(
          liveRegion: true,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            spacing: 6,
            children: [
              Text(title, style: bbText(16, colors.brandText, weight: 800)),
              Text(body, style: bbText(14, colors.text)),
              for (final reason in reasons)
                Text(
                  '• ${_reasonLabel(context, reason)}',
                  style: bbText(13, colors.secondary),
                ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _quoteSummaryCard(
    BuildContext context,
    BloomColors colors,
    AccountData quote,
    String currency,
  ) {
    final mode = quote['mode'] as String?;
    final modeLabel = mode == 'merchant'
        ? bbCopy(context, 'التوصيل عبر المطعم', 'Merchant delivery')
        : bbCopy(context, 'التوصيل عبر المنصة', 'Platform delivery');
    final expiresLabel = _formatExpiry(context, quote['expires_at'] as String?);
    final rawLines = (quote['lines'] as List?) ?? const [];
    final subtotal = (quote['subtotal'] as String?) ?? '0.00';
    final fee = (quote['fee'] as String?) ?? '0.00';
    final discount = (quote['discount'] as String?) ?? '0.00';
    final total = (quote['total'] as String?) ?? '0.00';
    final promoCode = switch (quote['coupon_error'] == null ? quote['coupon_code'] : null) {
      final String code when code.isNotEmpty => code,
      _ => null,
    };

    return Card.outlined(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          spacing: 8,
          children: [
            Text(modeLabel, style: bbText(16, colors.brandText, weight: 800)),
            if (expiresLabel != null)
              Text(expiresLabel, style: bbText(13, colors.muted)),
            const Divider(),
            for (final raw in rawLines)
              if (raw is Map<String, dynamic>)
                _lineItem(context, colors, raw, currency),
            const Divider(),
            _amountRow(
              bbCopy(context, 'المجموع الفرعي', 'Subtotal'),
              '$subtotal $currency',
              bbText(15, colors.text),
            ),
            _amountRow(
              bbCopy(context, 'رسوم التوصيل', 'Delivery fee'),
              '$fee $currency',
              bbText(15, colors.text),
            ),
            if (promoCode != null)
              _amountRow(
                bbCopy(context, 'رمز العرض', 'Promotion code'),
                promoCode,
                bbText(15, colors.brandText, weight: 700),
              ),
            _amountRow(
              bbCopy(context, 'الخصم', 'Discount'),
              '$discount $currency',
              bbText(15, colors.text),
            ),
            _amountRow(
              bbCopy(context, 'الإجمالي', 'Total'),
              '$total $currency',
              bbText(18, colors.text, weight: 800),
            ),
          ],
        ),
      ),
    );
  }

  Widget _couponCard(
    BuildContext context,
    BloomColors colors,
    AccountData quote,
  ) {
    final couponError = switch (quote['coupon_error']) {
      final String code when code.isNotEmpty => code,
      _ => null,
    };
    final promoCode = switch (quote['coupon_error'] == null ? quote['coupon_code'] : null) {
      final String code when code.isNotEmpty => code,
      _ => null,
    };
    final hasCode =
        (_appliedCoupon != null && _appliedCoupon!.isNotEmpty) ||
        promoCode != null ||
        quote['coupon_code'] is String;
    final busy = _loading || _reviewing || _placing;
    return Card.outlined(
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          spacing: 8,
          children: [
            Text(
              bbCopy(context, 'رمز الكوبون', 'Coupon code'),
              style: bbText(16, colors.text, weight: 700),
            ),
            Row(
              spacing: 8,
              children: [
                Expanded(
                  child: TextField(
                    key: const ValueKey('coupon-code-field'),
                    controller: _couponController,
                    enabled: !busy,
                    textDirection: TextDirection.ltr,
                    textInputAction: TextInputAction.done,
                    onSubmitted: (_) => _applyCoupon(),
                    decoration: InputDecoration(
                      hintText: bbCopy(
                        context,
                        'أدخل رمزًا واحدًا',
                        'Enter one code',
                      ),
                      border: const OutlineInputBorder(),
                      isDense: true,
                    ),
                  ),
                ),
                FilledButton(
                  key: const ValueKey('coupon-apply-button'),
                  onPressed: busy ? null : _applyCoupon,
                  child: Text(bbCopy(context, 'تطبيق', 'Apply')),
                ),
              ],
            ),
            if (couponError != null)
              Semantics(
                liveRegion: true,
                child: Text(
                  couponErrorLabel(context, couponError),
                  style: bbText(13, colors.brandText, weight: 700),
                ),
              ),
            if (hasCode)
              TextButton(
                key: const ValueKey('coupon-remove-button'),
                onPressed: busy ? null : _removeCoupon,
                child: Text(bbCopy(context, 'إزالة الكوبون', 'Remove coupon')),
              ),
          ],
        ),
      ),
    );
  }

  Widget _amountRow(String label, String amount, TextStyle style) => Wrap(
    alignment: WrapAlignment.spaceBetween,
    spacing: 8,
    children: [
      Text(label, style: style),
      Text(amount, textDirection: TextDirection.ltr, style: style),
    ],
  );

  Widget _lineItem(
    BuildContext context,
    BloomColors colors,
    AccountData line,
    String currency,
  ) {
    final quantity = line['quantity'] ?? 1;
    final name = _localized(context, line['name']);
    final choices = ((line['choice_names'] as List?) ?? const [])
        .map((choice) => _localized(context, choice))
        .where((text) => text.isNotEmpty)
        .join(' · ');
    final amount = line['amount'] as String?;

    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        spacing: 2,
        children: [
          Text(
            '$quantity × $name',
            style: bbText(16, colors.text, weight: 700),
          ),
          if (choices.isNotEmpty)
            Text(choices, style: bbText(14, colors.secondary)),
          if (amount != null && amount.isNotEmpty)
            Text(
              '$amount $currency',
              textDirection: TextDirection.ltr,
              style: bbText(14, colors.brandText, weight: 700),
            ),
        ],
      ),
    );
  }

  String _localized(BuildContext context, Object? value) {
    if (value is String) return value;
    if (value is Map) {
      final isRtl = Directionality.of(context) == TextDirection.rtl;
      final preferred = isRtl ? value['ar'] : value['en'];
      final fallback = isRtl ? value['en'] : value['ar'];
      if (preferred is String && preferred.isNotEmpty) return preferred;
      if (fallback is String) return fallback;
    }
    return '';
  }

  String? _formatExpiry(BuildContext context, String? iso) {
    if (iso == null || iso.isEmpty) return null;
    final parsed = DateTime.tryParse(iso)?.toLocal();
    final value = parsed == null
        ? iso
        : '${parsed.hour.toString().padLeft(2, '0')}:${parsed.minute.toString().padLeft(2, '0')}';
    return bbCopy(context, 'تنتهي الصلاحية $value', 'Expires $value');
  }

  List<String> _readReasons(AccountData? data) {
    final raw = data?['reasons'];
    if (raw is! List) return const [];
    final seen = <String>{};
    final result = <String>[];
    for (final item in raw) {
      if (item is String && item.isNotEmpty && seen.add(item)) {
        result.add(item);
      }
    }
    return result;
  }

  bool _isPositiveAmount(String raw) {
    final match = RegExp(r'^([0-9]+)(?:\.([0-9]{1,2}))?$').firstMatch(raw.trim());
    if (match == null) return false;
    final whole = int.parse(match.group(1)!);
    final frac = int.parse((match.group(2) ?? '').padRight(2, '0'));
    return whole > 0 || frac > 0;
  }

  String _errorTitle(BuildContext context, String code) => switch (code) {
    'empty_cart' => bbCopy(context, 'السلة فارغة', 'Your cart is empty'),
    'invalid_quote' => bbCopy(context, 'عرض سعر غير صالح', 'Invalid quote'),
    'payment_unavailable' => bbCopy(
      context,
      'طريقة الدفع غير متاحة. راجع عرض السعر مجددًا.',
      'Payment method unavailable. Review your quote again.',
    ),
    'cash_unavailable' => bbCopy(
      context,
      'الدفع عند الاستلام غير متاح.',
      'Cash on delivery is unavailable.',
    ),
    'idempotency_conflict' => bbCopy(
      context,
      'تعارض في إرسال الطلب',
      'Submission conflict',
    ),
    'quote_consumed' => bbCopy(
      context,
      'تم استخدام عرض السعر',
      'Quote already used',
    ),
    'address_not_found' => bbCopy(context, 'العنوان غير موجود', 'Address not found'),
    'address_changed' => bbCopy(context, 'تغيّر العنوان', 'Address changed'),
    'stale_cart' => bbCopy(context, 'تغيّرت السلة', 'Cart changed'),
    'cart_unavailable' => bbCopy(context, 'السلة غير متاحة', 'Cart unavailable'),
    'currency_mismatch' => bbCopy(context, 'عدم تطابق العملة', 'Currency mismatch'),
    'unsupported_destination' => bbCopy(
      context,
      'الوجهة غير مدعومة',
      'Unsupported destination',
    ),
    'quote_expired' => bbCopy(
      context,
      'انتهت صلاحية عرض السعر',
      'Quote expired',
    ),
    'quote_stale' => bbCopy(context, 'تغيّرت تفاصيل العرض', 'Quote updated'),
    'minimum_not_met' => bbCopy(
      context,
      'لم يكتمل الحد الأدنى للطلب',
      'Minimum order not met',
    ),
    'throttled' => bbCopy(context, 'محاولات كثيرة', 'Too many requests'),
    'unauthorized' => bbCopy(context, 'يرجى تسجيل الدخول', 'Sign in required'),
    _ => bbCopy(context, 'تعذّر تحميل العرض', 'Could not load quote'),
  };

  String _errorBody(BuildContext context, String code) => switch (code) {
    'empty_cart' => bbCopy(
      context,
      'أضف أصنافًا إلى السلة للحصول على عرض سعر.',
      'Add items to your cart before requesting a quote.',
    ),
    'unsupported_destination' => bbCopy(
      context,
      'هذا العنوان خارج نطاق التوصيل لهذا المطعم. اختر عنوانًا آخر أو أعد المحاولة.',
      'This address is outside the delivery area for this restaurant. Switch addresses or retry.',
    ),
    'cart_unavailable' => bbCopy(
      context,
      'بعض الأصناف في السلة لم تعد متاحة حاليًا.',
      'Some items in your cart are currently unavailable.',
    ),
    'stale_cart' => bbCopy(
      context,
      'تم تعديل السلة. حدّث العرض للمتابعة.',
      'Your cart was updated. Refresh to get a new quote.',
    ),
    'address_not_found' || 'address_changed' => bbCopy(
      context,
      'تم تعديل عنوان التوصيل أو حذفه. اختر عنوانًا صالحًا وأعد المحاولة.',
      'The selected address was changed or removed. Refresh to select a valid address.',
    ),
    'currency_mismatch' => bbCopy(
      context,
      'عملة التوصيل لا تطابق عملة الأصناف في السلة.',
      'Delivery currency does not match the items in your cart.',
    ),
    'quote_expired' => bbCopy(
      context,
      'انتهت صلاحية عرض السعر هذا. حدّث العرض للحصول على سعر جديد.',
      'This quote has expired. Refresh to get a new quote.',
    ),
    'quote_stale' => bbCopy(
      context,
      _quote != null
          ? 'تغيّرت تفاصيل الطلب منذ هذا العرض. تم عرض بديل جديد غير مراجَع — راجعه قبل المتابعة.'
          : 'تغيّرت تفاصيل الطلب. حدّث العرض للحصول على أحدث الأسعار.',
      _quote != null
          ? 'Order terms changed. A replacement quote is shown below unreviewed — review it before continuing.'
          : 'Order terms changed. Refresh to fetch the latest quote.',
    ),
    'minimum_not_met' => bbCopy(
      context,
      'الطلب أقل من الحد الأدنى المطلوب للتوصيل.',
      'Your order is below the delivery minimum.',
    ),
    'cash_unavailable' || 'payment_unavailable' => bbCopy(
      context,
      'لم يتم إرسال الطلب. سلتك لم تتغيّر.',
      'Your order was not placed. Your cart is unchanged.',
    ),
    'invalid_quote' => bbCopy(
      context,
      'تعذّر التحقق من عرض السعر. حدّث العرض وحاول مجددًا.',
      'This quote could not be verified. Refresh and try again.',
    ),
    'idempotency_conflict' => bbCopy(
      context,
      'تم استخدام مفتاح الإرسال نفسه مع بيانات مختلفة. حدّث العرض وأعد المحاولة.',
      'This submission key was already used with different details. Refresh and try again.',
    ),
    'quote_consumed' => bbCopy(
      context,
      'تم استخدام عرض السعر هذا لإنشاء طلب سابق.',
      'This quote was already used for another order.',
    ),
    _ => bbCopy(
      context,
      'حدث خطأ أثناء تحميل عرض السعر. حاول مجددًا.',
      'Something went wrong while loading the quote. Please try again.',
    ),
  };

  String _reasonLabel(BuildContext context, String code) => switch (code) {
    'price_changed' => bbCopy(
      context,
      'تغيّر سعر أحد الأصناف.',
      'Price changed.',
    ),
    'stock_changed' => bbCopy(
      context,
      'تغيّر توفر أحد الأصناف.',
      'Stock changed.',
    ),
    'cart_changed' => bbCopy(context, 'تغيّرت السلة.', 'Cart changed.'),
    'cart_empty' => bbCopy(
      context,
      'أصبحت السلة فارغة.',
      'Cart is now empty.',
    ),
    'options_changed' => bbCopy(
      context,
      'تغيّرت خيارات الأصناف.',
      'Options changed.',
    ),
    'address_changed' => bbCopy(
      context,
      'تغيّر عنوان التوصيل.',
      'Address changed.',
    ),
    'address_inaccessible' => bbCopy(
      context,
      'عنوان التوصيل غير متاح.',
      'Address is inaccessible.',
    ),
    'coverage_changed' => bbCopy(
      context,
      'تغيّر نطاق التوصيل.',
      'Coverage lost or changed.',
    ),
    'fee_changed' => bbCopy(
      context,
      'تغيّرت رسوم التوصيل.',
      'Delivery fee changed.',
    ),
    'mode_changed' => bbCopy(
      context,
      'تغيّرت طريقة التوصيل.',
      'Delivery mode changed.',
    ),
    'minimum_changed' => bbCopy(
      context,
      'تغيّر الحد الأدنى للطلب.',
      'Minimum order changed.',
    ),
    'currency_changed' => bbCopy(
      context,
      'تغيّرت العملة.',
      'Currency changed.',
    ),
    'minimum_not_met' => bbCopy(
      context,
      'لم يتم بلوغ الحد الأدنى للطلب.',
      'Minimum order not met.',
    ),
    'expired' => bbCopy(
      context,
      'انتهت صلاحية عرض السعر.',
      'Quote expired.',
    ),
    'restaurant_unavailable' => bbCopy(
      context,
      'المطعم مغلق أو متوقف حاليًا.',
      'Restaurant is currently unavailable.',
    ),
    'promotion_changed' => bbCopy(
      context,
      'تغيّر العرض الترويجي أو انتهت صلاحيته.',
      'Promotion changed or expired.',
    ),
    _ => bbCopy(
      context,
      'تغيّرت تفاصيل عرض السعر.',
      'Quote details changed.',
    ),
  };
}
