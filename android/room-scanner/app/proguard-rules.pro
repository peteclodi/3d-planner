# Kotlinx Serialization
-keepattributes *Annotation*, InnerClasses
-dontnote kotlinx.serialization.AnnotationsKt
-keepclassmembers class kotlinx.serialization.json.** {
    *** Companion;
}
-keepclasseswithmembers class kotlinx.serialization.json.** {
    kotlinx.serialization.KSerializer serializer(...);
}
-keep,includedescriptorclasses class com.threedplanner.roomscanner.model.**$$serializer { *; }
-keepclassmembers class com.threedplanner.roomscanner.model.** {
    *** Companion;
}
-keepclasseswithmembers class com.threedplanner.roomscanner.model.** {
    kotlinx.serialization.KSerializer serializer(...);
}
-keep,includedescriptorclasses class com.threedplanner.roomscanner.data.**$$serializer { *; }
-keepclassmembers class com.threedplanner.roomscanner.data.** {
    *** Companion;
}
-keepclasseswithmembers class com.threedplanner.roomscanner.data.** {
    kotlinx.serialization.KSerializer serializer(...);
}

# ARCore
-keep class com.google.ar.core.** { *; }
-keep interface com.google.ar.core.** { *; }

# OkHttp
-dontwarn okhttp3.**
-dontwarn okio.**

# Android Credential Manager & Google Identity Services
-keep class androidx.credentials.** { *; }
-keep class com.google.android.libraries.identity.googleid.** { *; }
-dontwarn androidx.credentials.**
