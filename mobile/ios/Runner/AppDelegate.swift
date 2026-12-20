import CoreLocation
import Flutter
import PassKit
import UIKit

@main
@objc class AppDelegate: FlutterAppDelegate, FlutterImplicitEngineDelegate {
  private let location = DeliveryLocation()

  override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }

  func didInitializeImplicitFlutterEngine(_ engineBridge: FlutterImplicitEngineBridge) {
    GeneratedPluginRegistrant.register(with: engineBridge.pluginRegistry)
    guard let registrar = engineBridge.pluginRegistry.registrar(forPlugin: "DeliveryLocation") else {
      return
    }
    let channel = FlutterMethodChannel(name: "bloombite/location", binaryMessenger: registrar.messenger())
    channel.setMethodCallHandler(location.handle)

    let payments = FlutterMethodChannel(name: "bloombite/payments", binaryMessenger: registrar.messenger())
    payments.setMethodCallHandler { call, result in
      guard call.method == "canMakePayments" else { return result(FlutterMethodNotImplemented) }
      result(PKPaymentAuthorizationController.canMakePayments())
    }
  }
}

private final class DeliveryLocation: NSObject, CLLocationManagerDelegate {
  private var manager: CLLocationManager?
  private var pending: FlutterResult?
  private var timeout: Timer?

  func handle(_ call: FlutterMethodCall, result: @escaping FlutterResult) {
    if call.method == "cancel" {
      finish(nil)
      result(nil)
      return
    }
    guard call.method == "position" else { return result(FlutterMethodNotImplemented) }
    guard pending == nil else { return result(nil) }
    pending = result
    timeout = Timer.scheduledTimer(withTimeInterval: 25, repeats: false) { [weak self] _ in
      self?.finish(nil)
    }
    // The initial authorization callback starts the one-shot request.
    let manager = CLLocationManager()
    self.manager = manager
    manager.delegate = self
  }

  func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
    guard manager === self.manager else { return }
    switch manager.authorizationStatus {
    case .notDetermined:
      manager.requestWhenInUseAuthorization()
    case .authorizedAlways, .authorizedWhenInUse:
      manager.requestLocation()
    default:
      finish(nil)
    }
  }

  func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
    guard manager === self.manager else { return }
    finish(locations.last)
  }

  func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
    if manager === self.manager { finish(nil) }
  }

  private func finish(_ point: CLLocation?) {
    timeout?.invalidate()
    manager?.delegate = nil
    manager?.stopUpdatingLocation()
    manager = nil
    let result = pending
    pending = nil
    result?(point.map { location -> [Any] in
      [location.coordinate.latitude, location.coordinate.longitude,
       Int64(location.timestamp.timeIntervalSince1970 * 1000)]
    })
  }
}
