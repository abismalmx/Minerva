# Add project specific ProGuard rules here.
# You can control the set of applied configuration files using the
# proguardFiles setting in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# Puente nativo del WebView (tema de barras y portapapeles).
-keepclassmembers class com.minerva.app.MainActivity$MinervaBridge {
  @android.webkit.JavascriptInterface <methods>;
}
-keep class com.minerva.app.MainActivity$MinervaBridge { *; }

# Uncomment this to preserve the line number information for
# debugging stack traces.
#-keepattributes SourceFile,LineNumberTable

# If you keep the line number information, uncomment this to
# hide the original source file name.
#-renamesourcefileattribute SourceFile