import 'dart:async';
import 'dart:js_interop';

import 'package:web/web.dart' as web;

// The browser's one-shot API doesn't have a cancellation handle.
void cancel() {}

Future<(double, double)> position() async {
  final (lat, lng, _) = await reading();
  return (lat, lng);
}

Future<(double, double, int?)> reading() {
  final result = Completer<(double, double, int?)>();
  web.window.navigator.geolocation.getCurrentPosition(
    ((web.GeolocationPosition position) {
      result.complete((
        position.coords.latitude,
        position.coords.longitude,
        position.timestamp,
      ));
    }).toJS,
    ((web.GeolocationPositionError _) {
      result.completeError(StateError('Location unavailable'));
    }).toJS,
    web.PositionOptions(timeout: 20000, enableHighAccuracy: true),
  );
  return result.future;
}
