plugins {
  alias(libs.plugins.android.application)
  alias(libs.plugins.kotlin.android)
  alias(libs.plugins.compose.compiler)
  alias(libs.plugins.kotlin.serialization)
  alias(libs.plugins.google.services)
}

val visionApiBaseUrl: String =
  (project.findProperty("visionApiBaseUrl") as? String)
    ?.trim()
    ?.takeIf { it.isNotEmpty() }
    ?: "https://three-d-planner-c9d93.web.app"

val appVersionProp: String =
  (project.findProperty("appVersion") as? String)
    ?.trim()
    ?.takeIf { it.isNotEmpty() }
    ?: "1.0.1"

val versionCodeProp: Int =
  (project.findProperty("versionCode") as? String)
    ?.trim()
    ?.toIntOrNull()
    ?.takeIf { it > 0 }
    ?: 1

val commitShaProp: String =
  (project.findProperty("commitSha") as? String)
    ?.trim()
    ?.takeIf { it.isNotEmpty() }
    ?: "dev"

val buildNumberProp: String =
  (project.findProperty("buildNumber") as? String)
    ?.trim()
    ?.takeIf { it.isNotEmpty() }
    ?: "0"

val builtAtProp: String =
  (project.findProperty("builtAt") as? String)
    ?.trim()
    ?: ""

val manifestUrlProp: String =
  (project.findProperty("manifestUrl") as? String)
    ?.trim()
    ?.takeIf { it.isNotEmpty() }
    ?: "https://three-d-planner-c9d93.web.app/downloads/manifest.json"

val debugAppCheckToken: String =
  (project.findProperty("debugAppCheckToken") as? String)
    ?.trim()
    ?: ""

val releaseKeystorePath: String? = System.getenv("ANDROID_KEYSTORE_PATH")?.takeIf { it.isNotBlank() }
val releaseKeystorePassword: String? = System.getenv("ANDROID_KEYSTORE_PASSWORD")?.takeIf { it.isNotBlank() }
val releaseKeyAlias: String? = System.getenv("ANDROID_KEY_ALIAS")?.takeIf { it.isNotBlank() }
val releaseKeyPassword: String? = System.getenv("ANDROID_KEY_PASSWORD")?.takeIf { it.isNotBlank() }
val hasReleaseSigning: Boolean =
  releaseKeystorePath != null &&
    releaseKeystorePassword != null &&
    releaseKeyAlias != null &&
    releaseKeyPassword != null &&
    file(releaseKeystorePath).isFile

fun String.escapeForBuildConfig(): String =
  replace("\\", "\\\\").replace("\"", "\\\"")

android {
  namespace = "com.threedplanner.roomscanner"
  compileSdk = 35

  defaultConfig {
    applicationId = "com.threedplanner.roomscanner"
    minSdk = 26
    targetSdk = 35
    versionCode = versionCodeProp
    versionName = appVersionProp

    buildConfigField(
      "String",
      "VISION_API_BASE_URL",
      "\"${visionApiBaseUrl.escapeForBuildConfig()}\"",
    )
    buildConfigField(
      "String",
      "APP_VERSION",
      "\"${appVersionProp.escapeForBuildConfig()}\"",
    )
    buildConfigField(
      "String",
      "COMMIT_SHA",
      "\"${commitShaProp.escapeForBuildConfig()}\"",
    )
    buildConfigField(
      "String",
      "BUILD_NUMBER",
      "\"${buildNumberProp.escapeForBuildConfig()}\"",
    )
    buildConfigField(
      "String",
      "BUILT_AT",
      "\"${builtAtProp.escapeForBuildConfig()}\"",
    )
    buildConfigField(
      "String",
      "DOWNLOADS_MANIFEST_URL",
      "\"${manifestUrlProp.escapeForBuildConfig()}\"",
    )
    buildConfigField(
      "String",
      "DEBUG_APP_CHECK_TOKEN",
      "\"${debugAppCheckToken.escapeForBuildConfig()}\"",
    )
  }

  signingConfigs {
    if (hasReleaseSigning) {
      create("release") {
        storeFile = file(releaseKeystorePath!!)
        storePassword = releaseKeystorePassword
        keyAlias = releaseKeyAlias
        keyPassword = releaseKeyPassword
      }
    }
  }

  buildTypes {
    debug {
      applicationIdSuffix = ".debug"
      isMinifyEnabled = false
    }
    release {
      isMinifyEnabled = true
      isShrinkResources = true
      if (hasReleaseSigning) {
        signingConfig = signingConfigs.getByName("release")
      }
      proguardFiles(
        getDefaultProguardFile("proguard-android-optimize.txt"),
        "proguard-rules.pro",
      )
    }
  }

  compileOptions {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
  }

  kotlinOptions {
    jvmTarget = "17"
  }

  buildFeatures {
    compose = true
    aidl = false
    buildConfig = true
    shaders = false
  }

  packaging {
    resources {
      excludes += "/META-INF/{AL2.0,LGPL2.1}"
    }
  }

  lint {
    abortOnError = true
    warningsAsErrors = false
    checkReleaseBuilds = false
    disable += listOf("GradleDependency", "AndroidGradlePluginVersion")
  }
}

kotlin {
  jvmToolchain(17)
}

dependencies {
  val composeBom = platform(libs.androidx.compose.bom)
  implementation(composeBom)

  // Core Android & Lifecycle
  implementation(libs.androidx.core.ktx)
  implementation(libs.androidx.lifecycle.runtime.ktx)
  implementation(libs.androidx.lifecycle.runtime.compose)
  implementation(libs.androidx.lifecycle.viewmodel.compose)
  implementation(libs.androidx.activity.compose)
  implementation(libs.androidx.fragment)

  // Jetpack Compose (Material 3)
  implementation(libs.androidx.compose.ui)
  implementation(libs.androidx.compose.ui.graphics)
  implementation(libs.androidx.compose.ui.tooling.preview)
  implementation(libs.androidx.compose.material3)
  implementation(libs.androidx.compose.material.icons.extended)
  debugImplementation(libs.androidx.compose.ui.tooling)
  debugImplementation(libs.androidx.compose.ui.test.manifest)

  // Coroutines & Serialization
  implementation(libs.kotlinx.coroutines.core)
  implementation(libs.kotlinx.coroutines.android)
  implementation(libs.kotlinx.coroutines.play.services)
  implementation(libs.kotlinx.serialization.json)

  // ARCore (Raw Depth + CameraIntrinsics + 6-DoF VIO)
  implementation(libs.arcore)

  // Networking, Firebase (Auth, Firestore Offline, App Check) & Credential Manager Google SSO
  implementation(libs.okhttp)
  val firebaseBom = platform(libs.firebase.bom)
  implementation(firebaseBom)
  implementation(libs.firebase.appcheck.playintegrity)
  implementation(libs.firebase.auth)
  implementation(libs.firebase.firestore)
  implementation(libs.firebase.storage)
  implementation(libs.androidx.credentials)
  implementation(libs.androidx.credentials.play.services.auth)
  implementation(libs.googleid)

  // Pure JVM Unit Tests
  testImplementation(libs.junit)
  testImplementation(libs.kotlinx.coroutines.test)
  testImplementation(libs.okhttp.mockwebserver)
}
