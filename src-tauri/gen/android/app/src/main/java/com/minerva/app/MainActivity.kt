package com.minerva.app

import android.Manifest
import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.DocumentsContract
import android.provider.Settings
import android.view.ActionMode
import android.view.Menu
import android.view.View
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge
import androidx.annotation.Keep
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import org.json.JSONObject
import java.io.File

class MainActivity : TauriActivity() {
  // Las barras del sistema se pintan del color del canvas de la app (temas
  // claro/sepia/oscuro/OLED/custom) mediante el puente `MinervaNative`.
  private var canvasColor = "#FAF8F4"
  private var darkBars = false
  private lateinit var content: View
  // El ActionMode nativo se anula solo sobre el texto del EPUB (Minerva ya
  // dibuja su propia barra de selección); en el cuaderno, buscador, etc. se
  // conserva para poder copiar y pegar con el sistema.
  @Volatile internal var readerMode = false
  // WebView viva: el selector de carpetas del respaldo responde por WebView.
  private var webViewRef: WebView? = null

  override fun onCreate(savedInstanceState: Bundle?) {
    val prefs = getSharedPreferences("minerva", Context.MODE_PRIVATE)
    canvasColor = prefs.getString("canvasColor", "#FAF8F4") ?: "#FAF8F4"
    darkBars = prefs.getBoolean("darkBars", false)
    window.setBackgroundDrawable(ColorDrawable(parseColor(canvasColor)))

    enableEdgeToEdge()
    super.onCreate(savedInstanceState)

    content = findViewById(android.R.id.content)
    // El WebView no siempre expone env(safe-area-inset-*): el padding nativo
    // mantiene el contenido dentro de las barras del sistema en cualquier API.
    ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
      val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
      val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
      val bottom = maxOf(bars.bottom, ime.bottom)
      view.setPadding(bars.left, bars.top, bars.right, bottom)
      // Con el teclado abierto el padding ya deja libre el IME; se descuenta
      // del inset que recibe el WebView para que no lo aplique dos veces.
      if (ime.bottom > 0) insets.inset(0, 0, 0, ime.bottom) else insets
    }
    applyTheme(canvasColor, darkBars)
  }

  override fun onResume() {
    super.onResume()
    // Reaplicar tras cambios de configuración del sistema (modo oscuro,
    // rotación) sin esperar al siguiente cambio de tema en la app.
    applyTheme(canvasColor, darkBars)
    // Al volver de los ajustes de permisos el estado puede haber cambiado.
    webViewRef?.post {
      webViewRef?.evaluateJavascript(
        "window.minervaBackupAccessChanged && window.minervaBackupAccessChanged();",
        null,
      )
    }
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    webViewRef = webView
    webView.addJavascriptInterface(MinervaBridge(this), "MinervaNative")
  }

  // --- Respaldo: acceso al almacenamiento y selector de carpeta (SAF) ---

  /** «Acceso a todos los archivos» (Android 11+) o escritura externa (antes). */
  internal fun hasAllFilesAccess(): Boolean =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      Environment.isExternalStorageManager()
    } else {
      checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) ==
        PackageManager.PERMISSION_GRANTED
    }

  /** Abre la pantalla del sistema donde se concede ese acceso. */
  internal fun requestAllFilesAccess() {
    runOnUiThread {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        val intent = Intent(
          Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION,
          Uri.parse("package:" + packageName),
        )
        try {
          startActivity(intent)
        } catch (_: Exception) {
          try {
            startActivity(Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION))
          } catch (_: Exception) {
            // Sin pantalla disponible: la app seguirá avisando del permiso.
          }
        }
      } else {
        requestPermissions(
          arrayOf(Manifest.permission.WRITE_EXTERNAL_STORAGE),
          REQUEST_WRITE_STORAGE,
        )
      }
    }
  }

  /** Abre el selector nativo de carpetas; el resultado llega a la WebView. */
  internal fun pickBackupFolder(): Boolean {
    return try {
      val intent = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE)
      intent.addFlags(
        Intent.FLAG_GRANT_READ_URI_PERMISSION or
          Intent.FLAG_GRANT_WRITE_URI_PERMISSION or
          Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION or
          Intent.FLAG_GRANT_PREFIX_URI_PERMISSION,
      )
      @Suppress("DEPRECATION")
      startActivityForResult(intent, REQUEST_PICK_FOLDER)
      true
    } catch (_: Exception) {
      false
    }
  }

  override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
    if (requestCode == REQUEST_PICK_FOLDER) {
      val uri = data?.data
      if (resultCode != Activity.RESULT_OK || uri == null) {
        notifyFolderPicked("{\"cancelled\":true}")
        return
      }
      try {
        contentResolver.takePersistableUriPermission(
          uri,
          Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION,
        )
      } catch (_: Exception) {
        // Sin permiso persistente el árbol sigue sirviendo en esta sesión.
      }
      val path = treeUriToPath(uri)
      val writable = path != null && ensureWritable(File(path))
      val payload = JSONObject()
      if (path != null) payload.put("path", path)
      payload.put("writable", writable)
      notifyFolderPicked(payload.toString())
      return
    }
    super.onActivityResult(requestCode, resultCode, data)
  }

  /** `payloadJson` es el JSON de la elección; la WebView lo recibe como texto. */
  private fun notifyFolderPicked(payloadJson: String) {
    val script =
      "window.minervaBackupFolder && window.minervaBackupFolder(" +
        JSONObject.quote(payloadJson) + ");"
    webViewRef?.post { webViewRef?.evaluateJavascript(script, null) }
  }

  /** Documentos/Descargas/SD del selector SAF pasan a una ruta real. */
  private fun treeUriToPath(uri: Uri): String? {
    val docId = try {
      DocumentsContract.getTreeDocumentId(uri)
    } catch (_: Exception) {
      null
    } ?: return null
    val parts = docId.split(":")
    val volume = parts.getOrNull(0) ?: return null
    val relative = parts.getOrNull(1) ?: ""
    val base = when {
      volume.equals("primary", ignoreCase = true) ->
        Environment.getExternalStorageDirectory().absolutePath
      volume.isNotEmpty() -> "/storage/" + volume
      else -> return null
    }
    return if (relative.isEmpty()) base + "/Minerva/Respaldos" else base + "/" + relative
  }

  /** Un archivo de prueba confirma que la carpeta es escribible de verdad. */
  private fun ensureWritable(dir: File): Boolean {
    return try {
      if (!dir.exists() && !dir.mkdirs()) return false
      val probe = File(dir, ".escritura-minerva")
      probe.writeText("ok")
      probe.delete()
      true
    } catch (_: Exception) {
      false
    }
  }

  internal fun applyTheme(colorHex: String, dark: Boolean) {
    canvasColor = colorHex
    darkBars = dark
    val color = parseColor(colorHex)
    window.setBackgroundDrawable(ColorDrawable(color))
    if (::content.isInitialized) content.setBackgroundColor(color)
    WindowCompat.getInsetsController(window, window.decorView).apply {
      isAppearanceLightStatusBars = !dark
      isAppearanceLightNavigationBars = !dark
    }
    // Barras transparentes sobre el fondo que acabamos de pintar y sin scrim
    // de contraste: las franjas superior e inferior son continuas con la app.
    @Suppress("DEPRECATION")
    window.statusBarColor = Color.TRANSPARENT
    @Suppress("DEPRECATION")
    window.navigationBarColor = Color.TRANSPARENT
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      window.isStatusBarContrastEnforced = false
      window.isNavigationBarContrastEnforced = false
    }
    getSharedPreferences("minerva", Context.MODE_PRIVATE)
      .edit()
      .putString("canvasColor", colorHex)
      .putBoolean("darkBars", dark)
      .apply()
  }

  internal fun readClipboard(): String {
    val manager = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
    val clip = manager.primaryClip ?: return ""
    if (clip.itemCount == 0) return ""
    return clip.getItemAt(0).coerceToText(this)?.toString() ?: ""
  }

  internal fun writeClipboard(text: String) {
    runOnUiThread {
      val manager = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
      manager.setPrimaryClip(ClipData.newPlainText("Minerva", text))
    }
  }

  private fun parseColor(value: String): Int =
    try {
      Color.parseColor(value)
    } catch (_: IllegalArgumentException) {
      Color.parseColor("#FAF8F4")
    }

  override fun onActionModeStarted(mode: ActionMode?) {
    if (readerMode) {
      mode?.menu?.clear()
      mode?.finish()
    }
    super.onActionModeStarted(mode)
  }

  override fun onWindowStartingActionMode(callback: ActionMode.Callback?, type: Int): ActionMode? {
    if (readerMode && type == ActionMode.TYPE_FLOATING) {
      return object : ActionMode() {
        override fun setTitle(title: CharSequence?) {}
        override fun setTitle(resId: Int) {}
        override fun setSubtitle(subtitle: CharSequence?) {}
        override fun setSubtitle(resId: Int) {}
        override fun setCustomView(view: View?) {}
        override fun invalidate() {}
        override fun finish() {}
        override fun getMenu(): Menu? = null
        override fun getTitle(): CharSequence? = null
        override fun getSubtitle(): CharSequence? = null
        override fun getCustomView(): View? = null
        override fun getMenuInflater(): android.view.MenuInflater? = null
      }
    }
    return super.onWindowStartingActionMode(callback, type)
  }

  @Keep
  class MinervaBridge(private val activity: MainActivity) {
    @JavascriptInterface
    fun setTheme(canvasColor: String, dark: Boolean) {
      activity.runOnUiThread { activity.applyTheme(canvasColor, dark) }
    }

    @JavascriptInterface
    fun setReaderMode(active: Boolean) {
      activity.readerMode = active
    }

    @JavascriptInterface
    fun readClipboard(): String = activity.readClipboard()

    @JavascriptInterface
    fun writeClipboard(text: String) {
      activity.writeClipboard(text)
    }

    @JavascriptInterface
    fun hasAllFilesAccess(): Boolean = activity.hasAllFilesAccess()

    @JavascriptInterface
    fun requestAllFilesAccess() {
      activity.requestAllFilesAccess()
    }

    @JavascriptInterface
    fun pickBackupFolder(): Boolean = activity.pickBackupFolder()
  }

  private companion object {
    private const val REQUEST_PICK_FOLDER = 7001
    private const val REQUEST_WRITE_STORAGE = 7002
  }
}