import 'package:flutter/foundation.dart';

/// Keep private fields out of storage and URLs. Saved points use a versioned
/// reference for coverage instead of a temporary confirmation.
@immutable
class DeliveryDestination {
  DeliveryDestination.fromJson(Map<String, dynamic> json)
    : address = json['address'] as String,
      instructions = json['instructions'] as String,
      latitude = json['latitude'] as String,
      longitude = json['longitude'] as String,
      confirmation = json['confirmation'] as String? ?? '',
      id = json['id'] as int?,
      revision = json['revision'] as int?,
      name = json['name'] as String?,
      isDefault = json['is_default'] as bool? ?? false {
    if (address.isEmpty ||
        (id == null
            ? confirmation.isEmpty
            : revision == null || name == null) ||
        coordinate(latitude, 90) == null ||
        coordinate(longitude, 180) == null) {
      throw const FormatException('Invalid destination');
    }
  }

  final String address, instructions, latitude, longitude, confirmation;
  final int? id, revision;
  final String? name;
  final bool isDefault;

  Map<String, int> get reference => {'id': id!, 'revision': revision!};

  Map<String, String> toJson() => {
    'address': address,
    'instructions': instructions,
    'latitude': latitude,
    'longitude': longitude,
    'confirmation': confirmation,
  };
}

double? coordinate(String input, int limit) {
  final value = input.trim();
  if (!RegExp(r'^-?[0-9]{1,3}(?:\.[0-9]{1,6})?$').hasMatch(value)) return null;
  final number = double.parse(value);
  return number.abs() <= limit ? number : null;
}
