plugins {
    id("com.android.application")
}

android {
    namespace = "store.valexboutique.ambassador"
    compileSdk = 35

    defaultConfig {
        // The Ambassador application keeps its established package identity.
        applicationId = "store.valexboutique.ambassador"
        minSdk = 23
        targetSdk = 35
        versionCode = 1
        versionName = "1.0.0"
    }

    flavorDimensions += "app"

    productFlavors {
        create("valex") {
            dimension = "app"
            applicationId = "store.valexboutique.app"
            buildConfigField("String", "START_URL", "\"https://valexboutique.store/?va_app=valex#/\"")
            buildConfigField("String", "STATUS_BAR_COLOR", "\"#FFFCF7\"")
            buildConfigField("String", "NAVIGATION_BAR_COLOR", "\"#FFFCF7\"")
            buildConfigField("boolean", "LIGHT_STATUS_BAR", "true")
        }

        create("ambassador") {
            dimension = "app"
            applicationId = "store.valexboutique.ambassador"
            buildConfigField("String", "START_URL", "\"https://valexboutique.store/?va_app=ambassador#/programme-ambassadeur\"")
            buildConfigField("String", "STATUS_BAR_COLOR", "\"#090A0D\"")
            buildConfigField("String", "NAVIGATION_BAR_COLOR", "\"#090A0D\"")
            buildConfigField("boolean", "LIGHT_STATUS_BAR", "false")
        }

        create("orders") {
            dimension = "app"
            applicationId = "store.valexboutique.orders"
            buildConfigField("String", "START_URL", "\"https://valexboutique.store/?va_app=orders#/commandes\"")
            buildConfigField("String", "STATUS_BAR_COLOR", "\"#172B49\"")
            buildConfigField("String", "NAVIGATION_BAR_COLOR", "\"#172B49\"")
            buildConfigField("boolean", "LIGHT_STATUS_BAR", "false")
        }

        create("management") {
            dimension = "app"
            applicationId = "store.valexboutique.management"
            buildConfigField("String", "START_URL", "\"https://valexboutique.store/?va_app=management#/tableau-de-bord\"")
            buildConfigField("String", "STATUS_BAR_COLOR", "\"#FFFCF7\"")
            buildConfigField("String", "NAVIGATION_BAR_COLOR", "\"#FFFCF7\"")
            buildConfigField("boolean", "LIGHT_STATUS_BAR", "true")
        }
    }

    buildFeatures {
        buildConfig = true
    }

    buildTypes {
        debug {
            // Debug APKs are side-by-side test installations, never the Play Store identity.
            applicationIdSuffix = ".debug"
            versionNameSuffix = "-test"
        }
        release {
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}
