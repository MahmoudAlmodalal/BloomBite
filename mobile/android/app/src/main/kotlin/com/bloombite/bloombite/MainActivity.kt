package com.bloombite.bloombite

import android.Manifest.permission.ACCESS_COARSE_LOCATION
import android.Manifest.permission.ACCESS_FINE_LOCATION
import android.content.pm.PackageManager.PERMISSION_GRANTED
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterActivity(), LocationListener {
    private val manager by lazy { getSystemService(LocationManager::class.java) }
    private val handler = Handler(Looper.getMainLooper())
    private val timeout = Runnable { finishLocation(null) }
    private var pending: MethodChannel.Result? = null
    private val permissionRequest = 427

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "bloombite/location")
            .setMethodCallHandler { call, result ->
                when {
                    call.method == "cancel" -> {
                        finishLocation(null)
                        result.success(null)
                    }
                    call.method != "position" -> result.notImplemented()
                    pending != null -> result.error("busy", null, null)
                    else -> {
                        pending = result
                        handler.postDelayed(timeout, 25000)
                        if (checkSelfPermission(ACCESS_COARSE_LOCATION) == PERMISSION_GRANTED) {
                            locate()
                        } else {
                            requestPermissions(
                                arrayOf(ACCESS_COARSE_LOCATION, ACCESS_FINE_LOCATION),
                                permissionRequest
                            )
                        }
                    }
                }
            }
    }

    override fun onRequestPermissionsResult(
        requestCode: Int, permissions: Array<out String>, grantResults: IntArray
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == permissionRequest && pending != null) locate()
    }

    @Suppress("DEPRECATION") // One update on Android versions predating getCurrentLocation.
    private fun locate() {
        if (checkSelfPermission(ACCESS_COARSE_LOCATION) != PERMISSION_GRANTED) {
            finishLocation(null)
            return
        }
        val provider = when {
            manager.isProviderEnabled(LocationManager.NETWORK_PROVIDER) -> LocationManager.NETWORK_PROVIDER
            checkSelfPermission(ACCESS_FINE_LOCATION) == PERMISSION_GRANTED &&
                manager.isProviderEnabled(LocationManager.GPS_PROVIDER) -> LocationManager.GPS_PROVIDER
            else -> return finishLocation(null)
        }
        try {
            manager.requestSingleUpdate(provider, this, Looper.getMainLooper())
        } catch (_: SecurityException) {
            finishLocation(null)
        }
    }

    private fun finishLocation(location: Location?) {
        val result = pending ?: return
        pending = null
        handler.removeCallbacks(timeout)
        manager.removeUpdates(this)
        result.success(location?.let { listOf(it.latitude, it.longitude, it.time) })
    }

    override fun onLocationChanged(location: Location) = finishLocation(location)
    override fun onProviderDisabled(provider: String) = finishLocation(null)
    override fun onProviderEnabled(provider: String) {}
    @Deprecated("Only called on older Android versions")
    override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) {}

    override fun onStop() {
        finishLocation(null)
        super.onStop()
    }
}
