import 'package:flutter/services.dart';

const _channel = MethodChannel('bloombite/location');

Future<void> cancel() async {
  try {
    await _channel.invokeMethod<void>('cancel');
  } on MissingPluginException {
    // Unsupported host.
  }
}

Future<(double, double)> position() async {
  final (lat, lng, _) = await reading();
  return (lat, lng);
}

Future<(double, double, int?)> reading() async {
  final point = await _channel.invokeListMethod<num>('position');
  if (point == null || point.length < 2) throw const FormatException();
  return (
    point[0].toDouble(),
    point[1].toDouble(),
    point.length == 3 ? point[2].toInt() : null,
  );
}
