plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
}

/** A release setting from an environment variable (as in the release workflow) or a Gradle property (~/.gradle/gradle.properties). */
fun releaseSetting(name: String): String? =
    (providers.environmentVariable(name).orNull ?: providers.gradleProperty(name).orNull)?.takeIf { it.isNotBlank() }

// The version comes from the release tag (v0.2.0 gives MYTVFLIX_VERSION=0.2.0): versionName 0.2.0 and
// versionCode 200 (major * 10000 + minor * 100 + patch). Without it, the values below.
val releaseVersion = releaseSetting("MYTVFLIX_VERSION")
val releaseVersionCode = releaseVersion?.let { version ->
    val (major, minor, patch) = Regex("""^(\d+)\.(\d+)\.(\d+)""").find(version)?.destructured
        ?: error("MYTVFLIX_VERSION must start with major.minor.patch, such as 0.2.0 (it is $version)")
    major.toInt() * 10_000 + minor.toInt() * 100 + patch.toInt()
}

// Release signing: the keystore made once by the owner (docs/development.md, "Releasing"). Without it, release builds
// are signed with the local debug key as before, so building on any computer keeps working.
val releaseKeystore = releaseSetting("ANDROID_KEYSTORE_FILE")

android {
    namespace = "com.mytvflix.tv"
    compileSdk = 37

    defaultConfig {
        applicationId = "com.mytvflix.tv"
        // Android 8.0 (API 26): below every Google TV device (they ship Android TV 10+), so the
        // Innovex TV is covered whatever its version. Raise it once ticket #2 records the TV's
        // Android TV OS version, but never above it.
        minSdk = 26
        // Not 37: Android 17 blocks home-network traffic for apps targeting it unless they ask
        // for the local-network permission.
        targetSdk = 36
        versionCode = releaseVersionCode ?: 1
        versionName = releaseVersion ?: "0.1.0"
    }

    signingConfigs {
        if (releaseKeystore != null) {
            create("release") {
                storeFile = file(releaseKeystore)
                storePassword = releaseSetting("ANDROID_KEYSTORE_PASSWORD")
                keyAlias = releaseSetting("ANDROID_KEY_ALIAS")
                keyPassword = releaseSetting("ANDROID_KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        // What goes on the TV: debug builds run Compose several times slower, which on a low-end
        // TV chip makes focus moves and scrolling stutter. Shrunk and optimised by R8. Signed with the
        // release keystore when there is one (GitHub Releases), else with the local debug key, so a
        // build made at home installs over a debug build (keeping its data) with no keystore to look after.
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            signingConfig = signingConfigs.getByName(if (releaseKeystore != null) "release" else "debug")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildFeatures {
        compose = true
    }

    testOptions {
        unitTests.isReturnDefaultValues = true
    }
}

dependencies {
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.compose.ui)
    implementation(libs.androidx.compose.foundation)
    implementation(libs.androidx.tv.material)
    implementation(libs.androidx.media3.exoplayer)
    implementation(libs.androidx.media3.ui)
    implementation(libs.okhttp)
    implementation(libs.kotlinx.coroutines.android)
    implementation(libs.kotlinx.serialization.json)
    implementation(libs.coil.compose)
    implementation(libs.coil.network.okhttp)

    testImplementation(libs.junit)
    testImplementation(libs.kotlinx.coroutines.test)
    testImplementation(libs.okhttp.mockwebserver)
}
