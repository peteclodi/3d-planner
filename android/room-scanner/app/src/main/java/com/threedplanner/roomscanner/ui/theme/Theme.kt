package com.threedplanner.roomscanner.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp

object ScannerPalette {
  val Background = Color(0xFF0B1015)
  val Surface = Color(0xFF131B23)
  val SurfaceElevated = Color(0xFF1C2733)
  val Outline = Color(0xFF2B3A4B)
  val TextPrimary = Color(0xFFF1F5F9)
  val TextSecondary = Color(0xFF9FB0C3)
  val Emerald = Color(0xFF22C55E)
  val EmeraldDark = Color(0xFF0D3321)
  val Amber = Color(0xFFF59E0B)
  val AmberDark = Color(0xFF3A280A)
  val Cyan = Color(0xFF38BDF8)
  val CyanDark = Color(0xFF0B2D3E)
  val Danger = Color(0xFFEF4444)
  val DangerDark = Color(0xFF3B1214)
}

private val ScannerDarkColorScheme = darkColorScheme(
  primary = ScannerPalette.Cyan,
  onPrimary = Color(0xFF04141D),
  primaryContainer = ScannerPalette.CyanDark,
  onPrimaryContainer = ScannerPalette.Cyan,
  secondary = ScannerPalette.Emerald,
  onSecondary = Color(0xFF041B0D),
  secondaryContainer = ScannerPalette.EmeraldDark,
  onSecondaryContainer = ScannerPalette.Emerald,
  tertiary = ScannerPalette.Amber,
  onTertiary = Color(0xFF221602),
  background = ScannerPalette.Background,
  onBackground = ScannerPalette.TextPrimary,
  surface = ScannerPalette.Surface,
  onSurface = ScannerPalette.TextPrimary,
  surfaceVariant = ScannerPalette.SurfaceElevated,
  onSurfaceVariant = ScannerPalette.TextSecondary,
  outline = ScannerPalette.Outline,
  error = ScannerPalette.Danger,
  onError = Color.White,
  errorContainer = ScannerPalette.DangerDark,
  onErrorContainer = ScannerPalette.Danger,
)

private val ScannerTypography = Typography(
  headlineMedium = TextStyle(
    fontWeight = FontWeight.Bold,
    fontSize = 26.sp,
    lineHeight = 32.sp,
    letterSpacing = (-0.5).sp,
  ),
  titleLarge = TextStyle(
    fontWeight = FontWeight.SemiBold,
    fontSize = 19.sp,
    lineHeight = 25.sp,
  ),
  titleMedium = TextStyle(
    fontWeight = FontWeight.SemiBold,
    fontSize = 15.sp,
    lineHeight = 20.sp,
  ),
  bodyMedium = TextStyle(
    fontWeight = FontWeight.Normal,
    fontSize = 14.sp,
    lineHeight = 20.sp,
  ),
  labelMedium = TextStyle(
    fontWeight = FontWeight.Medium,
    fontSize = 12.sp,
    lineHeight = 16.sp,
    letterSpacing = 0.3.sp,
  ),
  displaySmall = TextStyle(
    fontFamily = FontFamily.Monospace,
    fontWeight = FontWeight.Bold,
    fontSize = 36.sp,
    lineHeight = 42.sp,
    letterSpacing = 4.sp,
  ),
)

@Composable
fun RoomScannerTheme(content: @Composable () -> Unit) {
  MaterialTheme(
    colorScheme = ScannerDarkColorScheme,
    typography = ScannerTypography,
    content = content,
  )
}
