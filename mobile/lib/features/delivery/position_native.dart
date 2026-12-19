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
  final point = await _channel.invokeListMethod<double>('position');
  if (point == null || point.length != 2) throw const FormatException();
  return (point.first, point.last);
}
