plugins {
  alias(libs.plugins.android.application)
  alias(libs.plugins.kotlin.android)
  alias(libs.plugins.compose.compiler)
  alias(libs.plugins.kotlin.serialization)
}

val visionApiBaseUrl: String =
  (project.findProperty("visionApiBaseUrl") as? String)
    ?.trim()
    ?.takeIf { it.isNotEmpty() }
    ?: "https://three-d-planner-c9d93.web.app"

val debugAppCheckToken: String =
  (project.findProperty("debugAppCheckToken") as? String)
    ?.trim()
    ?: ""

fun String.escapeForBuildConfig(): String =
  replace("\\", "\\\\").replace("\"", "\\\"")

android {
  namespace = "com.threedplanner.roomscanner"
  compileSdk = 35

  defaultConfig {
    applicationId = "com.threedplanner.roomscanner"
    minSdk = 26
    targetSdk = 35
    versionCode = 1
    versionName = "1.0.0"

    buildConfigField(
      "String",
      "VISION_API_BASE_URL",
      "\"${visionApiBaseUrl.escapeForBuildConfig()}\"",
    )
    buildConfigField(
      "String",
      "DEBUG_APP_CHECK_TOKEN",
      "\"${debugAppCheckToken.escapeForBuildConfig()}\"",
    )
  }

  buildTypes {
    debug {
      isMinifyEnabled = false
    }
    release {
      isMinifyEnabled = true
      isShrinkResources = true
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
  implementation(libs.kotlinx.serialization.json)

  // ARCore (Raw Depth + CameraIntrinsics + 6-DoF VIO)
  implementation(libs.arcore)

  // Networking & Firebase App Check (Play Integrity)
  implementation(libs.okhttp)
  implementation(libs.firebase.appcheck.playintegrity)

  // Pure JVM Unit Tests
  testImplementation(libs.junit)
  testImplementation(libs.kotlinx.coroutines.test)
  testImplementation(libs.okhttp.mockwebserver)
}
