import 'package:material_ui/material_ui.dart';

import '../identity/customer_session.dart';
import 'address_book.dart';
import 'destination.dart';
import 'location_assistance.dart';
import 'pin_grid.dart';

typedef DeliveryMapBuilder = Widget Function({
  required double? latitude,
  required double? longitude,
  required void Function(double, double) onPlace,
});

class DestinationScreen extends StatelessWidget {
  const DestinationScreen({
    super.key,
    required this.session,
    this.mapBuilder = PinGrid.new,
  });
  final CustomerSession session;
  final DeliveryMapBuilder mapBuilder;

  @override
  Widget build(BuildContext context) => session.hasCustomerAccess
      ? AddressBook(
          session: session,
          editor: (saved) => _Editor(
            session: session,
            saved: saved,
            saving: true,
            mapBuilder: mapBuilder,
          ),
        )
      : _Editor(session: session, mapBuilder: mapBuilder);
}

class _Editor extends StatefulWidget {
  const _Editor({
    required this.session,
    required this.mapBuilder,
    this.saved,
    this.saving = false,
  });
  final CustomerSession session;
  final DeliveryMapBuilder mapBuilder;
  final DeliveryDestination? saved;
  final bool saving;

  @override
  State<_Editor> createState() => _EditorState();
}

class _EditorState extends State<_Editor> {
  late final selected = widget.session.destination;
  late final initial = widget.saving ? widget.saved : selected.value;
  late final name = TextEditingController(text: initial?.name);
  late final address = TextEditingController(text: initial?.address);
  late final instructions = TextEditingController(text: initial?.instructions);
  late final latitude = TextEditingController(text: initial?.latitude);
  late final longitude = TextEditingController(text: initial?.longitude);
  late bool reviewing = !widget.saving && initial != null;
  bool busy = false;
  int revision = 0;
  String? error;

  String copy(String en, String ar) =>
      Localizations.localeOf(context).languageCode == 'en' ? en : ar;

  @override
  void dispose() {
    for (final field in [name, address, instructions, latitude, longitude]) {
      field.dispose();
    }
    super.dispose();
  }

  double? get lat => coordinate(latitude.text, 90);
  double? get lon => coordinate(longitude.text, 180);

  void changed(String _) {
    revision++;
    if (!widget.saving) selected.value = null;
    setState(() => error = null);
  }

  void place(double north, double east) {
    latitude.text = north.clamp(-90, 90).toStringAsFixed(6);
    longitude.text = east.clamp(-180, 180).toStringAsFixed(6);
    changed('');
  }

  void review() {
    FocusScope.of(context).unfocus();
    setState(() {
      if (widget.saving && name.text.trim().isEmpty) {
        error = copy('Name this address.', 'أدخل اسمًا للعنوان.');
      } else if (address.text.trim().isEmpty) {
        error = copy('Enter a street address.', 'أدخل عنوان الشارع.');
      } else if (lat == null || lon == null) {
        error = copy(
          'Use latitude −90 to 90 and longitude −180 to 180, with up to six decimal places.',
          'أدخل خط عرض بين ‎−90 و90 وخط طول بين ‎−180 و180 حتى ست منازل عشرية.',
        );
      } else {
        reviewing = true;
      }
    });
  }

  Map<String, String> get fields => {
    'address': address.text.trim(),
    'instructions': instructions.text.trim(),
    'latitude': lat!.toStringAsFixed(6),
    'longitude': lon!.toStringAsFixed(6),
  };

  Future<void> confirm() async {
    if (busy) return;
    setState(() {
      busy = true;
      error = null;
    });
    try {
      final result = await widget.session.confirmDestination(fields);
      if (!mounted || !ModalRoute.of(context)!.isCurrent) return;
      if (widget.saving) {
        final rows = await widget.session.addresses(
          change: {
            'action': widget.saved == null ? 'create' : 'update',
            ...?widget.saved?.reference,
            'name': name.text.trim(),
            'destination': result.toJson(),
          },
        );
        if (mounted && ModalRoute.of(context)!.isCurrent) {
          Navigator.of(context).pop(rows);
        }
      } else {
        selected.value = result;
      }
    } catch (failure) {
      if (!mounted) return;
      error = switch (failure is AccountError ? failure.code : '') {
        'address_changed' || 'address_not_found' => copy(
          'This address has changed. Go back and reopen it.',
          'تغيّر العنوان. ارجع وافتحه مجددًا.',
        ),
        'invalid_coordinates' => copy(
          'Check the pin coordinates.',
          'تحقق من إحداثيات الموقع.',
        ),
        'unroutable_point' => copy(
          'Edit the destination and move the pin closer to an accessible road.',
          'عدّل الوجهة وحرّك الدبوس إلى مكان أقرب إلى طريق يمكن الوصول إليه.',
        ),
        'invalid_address' || 'invalid_instructions' => copy(
          'Check the address and directions.',
          'تحقق من العنوان والإرشادات.',
        ),
        _ => copy(
          'Could not confirm this destination. Try again.',
          'تعذّر تأكيد الوجهة. حاول مجددًا.',
        ),
      };
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Widget input(TextEditingController control, String title, {int? length}) =>
      TextField(
        controller: control,
        onChanged: changed,
        autocorrect: false,
        enableSuggestions: false,
        maxLength: length,
        textDirection: length == null ? TextDirection.ltr : null,
        keyboardType: length == null
            ? const TextInputType.numberWithOptions(signed: true, decimal: true)
            : TextInputType.streetAddress,
        decoration: InputDecoration(
          labelText: title,
          border: const OutlineInputBorder(),
        ),
      );

  @override
  Widget build(BuildContext context) {
    final confirmed = !widget.saving && selected.value != null;
    final theme = Theme.of(context);
    return Scaffold(
      appBar: AppBar(title: Text(copy('Delivery address', 'عنوان التوصيل'))),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(20),
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 440),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                spacing: 12,
                children: [
                  if (!reviewing) ...[
                    if (widget.saving)
                      input(
                        name,
                        copy('Address name', 'اسم العنوان'),
                        length: 80,
                      ),
                    input(
                      address,
                      copy('Street address', 'عنوان الشارع'),
                      length: 250,
                    ),
                    LocationAssistance(
                      // Editing the address or pin discards pending lookups.
                      key: ValueKey(revision),
                      session: widget.session,
                      address: address,
                      onPin: place,
                    ),
                    input(
                      instructions,
                      copy('Entrance directions', 'إرشادات المدخل'),
                      length: 500,
                    ),
                    input(latitude, copy('Latitude', 'خط العرض')),
                    input(longitude, copy('Longitude', 'خط الطول')),
                    widget.mapBuilder(
                      latitude: lat,
                      longitude: lon,
                      onPlace: place,
                    ),
                  ] else ...[
                    Semantics(
                      liveRegion: true,
                      child: Text(
                        confirmed
                            ? copy('Destination confirmed', 'تم تأكيد الوجهة')
                            : copy('Review destination', 'مراجعة الوجهة'),
                        style: theme.textTheme.titleLarge,
                      ),
                    ),
                    if (widget.saving) Text(name.text.trim()),
                    Text(
                      address.text.trim(),
                      style: theme.textTheme.titleMedium,
                    ),
                    if (instructions.text.trim().isNotEmpty)
                      Text(instructions.text.trim()),
                    Text(
                      "${fields['latitude']}, ${fields['longitude']}",
                      textDirection: TextDirection.ltr,
                    ),
                  ],
                  if (error != null)
                    Semantics(
                      liveRegion: true,
                      child: Text(
                        error!,
                        style: TextStyle(color: theme.colorScheme.error),
                      ),
                    ),
                  if (busy) const LinearProgressIndicator(),
                  if (!reviewing)
                    FilledButton(
                      onPressed: review,
                      child: Text(copy('Review destination', 'مراجعة الوجهة')),
                    )
                  else ...[
                    if (confirmed)
                      FilledButton(
                        onPressed: () => Navigator.of(context).pop(),
                        child: Text(copy('Done', 'تم')),
                      )
                    else
                      FilledButton(
                        onPressed: busy ? null : confirm,
                        child: Text(
                          error == null
                              ? widget.saving
                                    ? copy('Confirm and save', 'تأكيد وحفظ')
                                    : copy(
                                        'Confirm destination',
                                        'تأكيد الوجهة',
                                      )
                              : copy('Retry', 'إعادة المحاولة'),
                        ),
                      ),
                    OutlinedButton(
                      onPressed: busy
                          ? null
                          : () => setState(() {
                              if (!widget.saving) selected.value = null;
                              reviewing = false;
                              error = null;
                            }),
                      child: Text(copy('Edit', 'تعديل')),
                    ),
                  ],
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
