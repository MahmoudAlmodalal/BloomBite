import 'package:flutter/foundation.dart';

/// A temporary destination. Keep its private fields out of storage and URLs.
@immutable
class DeliveryDestination {
  DeliveryDestination.fromJson(Map<String, dynamic> json)
    : address = json['address'] as String,
      instructions = json['instructions'] as String,
      latitude = json['latitude'] as String,
      longitude = json['longitude'] as String,
      confirmation = json['confirmation'] as String {
    if (address.isEmpty ||
        confirmation.isEmpty ||
        coordinate(latitude, 90) == null ||
        coordinate(longitude, 180) == null) {
      throw const FormatException('Invalid destination');
    }
  }

  final String address, instructions, latitude, longitude, confirmation;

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
