plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
    id("org.jetbrains.kotlin.plugin.serialization")
}

// Supabase config. The URL and the anon key are *public* (the anon key is meant to
// ship in clients; RLS protects the data). They can be overridden from
// gradle.properties or env vars, but sane defaults are baked in so the app builds
// and runs out of the box against the orbit-feedback backend.
val supabaseUrl: String =
    (project.findProperty("SUPABASE_URL") as String?)
        ?: System.getenv("SUPABASE_URL")
        ?: "https://wmdopfocqufsquzvemka.supabase.co"
val supabaseAnonKey: String =
    (project.findProperty("SUPABASE_ANON_KEY") as String?)
        ?: System.getenv("SUPABASE_ANON_KEY")
        ?: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndtZG9wZm9jcXVmc3F1enZlbWthIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzg4NTQ0NDcsImV4cCI6MjA5NDQzMDQ0N30.-NlpzYaBBQajFcwEQODxMj2vkUYOqWoFX4AkMng9_30"

android {
    namespace = "app.orbit.feedback"
    compileSdk = 35

    defaultConfig {
        // Package name registered in the Play Console. Independent of the code
        // namespace above; must match the app created in Play exactly.
        applicationId = "com.constantdynamics.orbit"
        minSdk = 26
        targetSdk = 35
        versionCode = 1
        versionName = "0.1.0"

        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"

        buildConfigField("String", "SUPABASE_URL", "\"$supabaseUrl\"")
        buildConfigField("String", "SUPABASE_ANON_KEY", "\"$supabaseAnonKey\"")
    }

    // Optional release signing: provide a keystore via env/properties (CI secrets).
    // Without it, the release build is produced unsigned and you sign on upload,
    // or rely on Play App Signing with an upload key configured in CI.
    val keystorePath = (System.getenv("ORBIT_KEYSTORE_FILE") ?: (project.findProperty("ORBIT_KEYSTORE_FILE") as String?))
        ?.takeIf { it.isNotBlank() }
    val hasKeystore = keystorePath != null && file(keystorePath).exists()
    signingConfigs {
        if (hasKeystore) {
            create("release") {
                storeFile = file(keystorePath!!)
                storePassword = System.getenv("ORBIT_KEYSTORE_PASSWORD") ?: (project.findProperty("ORBIT_KEYSTORE_PASSWORD") as String?)
                keyAlias = System.getenv("ORBIT_KEY_ALIAS") ?: (project.findProperty("ORBIT_KEY_ALIAS") as String?)
                keyPassword = System.getenv("ORBIT_KEY_PASSWORD") ?: (project.findProperty("ORBIT_KEY_PASSWORD") as String?)
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            if (hasKeystore) signingConfig = signingConfigs.getByName("release")
        }
        debug {
            applicationIdSuffix = ".debug"
            versionNameSuffix = "-debug"
        }
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
    packaging {
        resources.excludes += "/META-INF/{AL2.0,LGPL2.1}"
    }
}

dependencies {
    val composeBom = platform("androidx.compose:compose-bom:2024.10.01")
    implementation(composeBom)
    androidTestImplementation(composeBom)

    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.7")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.8.7")
    implementation("androidx.activity:activity-compose:1.9.3")

    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-graphics")
    implementation("androidx.compose.material3:material3")

    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.7.3")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")

    // Encrypted token storage (keystore-backed), per blueprint §1.
    implementation("androidx.security:security-crypto:1.1.0-alpha06")

    testImplementation("junit:junit:4.13.2")
    testImplementation("org.jetbrains.kotlinx:kotlinx-coroutines-test:1.9.0")

    debugImplementation("androidx.compose.ui:ui-tooling")
    implementation("androidx.compose.ui:ui-tooling-preview")
}
