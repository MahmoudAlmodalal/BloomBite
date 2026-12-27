import java.util.Properties

plugins {
    id("com.android.application")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

val signingFiles = mapOf(
    "customer" to rootProject.file("key.properties"),
    "driver" to rootProject.file("driver-key.properties"),
)

android {
    namespace = "com.bloombite.bloombite"
    compileSdk = flutter.compileSdkVersion
    ndkVersion = flutter.ndkVersion

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    defaultConfig {
        applicationId = "com.bloombite.bloombite"
        // You can update the following values to match your application needs.
        // For more information, see: https://flutter.dev/to/review-gradle-config.
        minSdk = flutter.minSdkVersion
        targetSdk = flutter.targetSdkVersion
        // Uses the version code from pubspec.yaml. When using split APKs, 1000 * ABI_VERSION
        // is added automatically by Flutter. (https://developer.android.com/studio/build/configure-apk-splits#configure-APK-versions)
        // You can force using the value of versionCode by specifying the `-P force-version-code-ignoring-abi=true`
        // flag during build.
        versionCode = flutter.versionCode
        versionName = flutter.versionName
    }

    signingConfigs {
        signingFiles.forEach { (role, signingFile) ->
            create(role) {
                if (signingFile.isFile) {
                    val keys = Properties()
                    signingFile.inputStream().use { keys.load(it) }
                    fun required(name: String) = requireNotNull(
                        keys.getProperty(name)?.takeIf { it.isNotBlank() }
                    ) { "Missing $name in android/${signingFile.name}" }

                    val alias = required("keyAlias")
                    val keystore = rootProject.file(required("storeFile"))
                    require(!alias.equals("androiddebugkey", ignoreCase = true) &&
                        !keystore.name.equals("debug.keystore", ignoreCase = true)) {
                        "Use a dedicated upload key for release builds."
                    }
                    storeFile = keystore
                    storePassword = required("storePassword")
                    keyAlias = alias
                    keyPassword = required("keyPassword")
                }
            }
        }
    }

    flavorDimensions += "role"
    productFlavors {
        create("customer") {
            dimension = "role"
            manifestPlaceholders["appLabel"] = "BloomBite"
            signingConfig = signingConfigs.getByName("customer")
        }
        create("driver") {
            dimension = "role"
            applicationIdSuffix = ".driver"
            manifestPlaceholders["appLabel"] = "BloomBite Driver"
            signingConfig = signingConfigs.getByName("driver")
        }
    }
}

// Flutter supplies -Ptarget. Prevent a driver binary replacing a customer install.
val flutterTarget = providers.gradleProperty("target").orElse("lib/main.dart").get()
val entrypoint = file(flutterTarget).name
signingFiles.forEach { (role, signingFile) ->
    val expected = if (role == "driver") "main_driver.dart" else "main.dart"
    val prefix = "pre" + role.replaceFirstChar { it.uppercase() }
    tasks.matching { it.name in listOf("${prefix}DebugBuild", "${prefix}ProfileBuild", "${prefix}ReleaseBuild") }
        .configureEach {
            doFirst {
                if (entrypoint != expected) {
                    throw GradleException("Use --flavor $role -t lib/$expected.")
                }
                if (name == "${prefix}ReleaseBuild" && !signingFile.isFile) {
                    throw GradleException("Release builds require android/${signingFile.name}.")
                }
            }
        }
}

kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}

flutter {
    source = "../.."
}
