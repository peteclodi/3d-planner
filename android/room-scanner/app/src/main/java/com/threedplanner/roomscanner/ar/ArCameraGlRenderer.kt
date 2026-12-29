package com.threedplanner.roomscanner.ar

import android.opengl.GLES11Ext
import android.opengl.GLES20
import android.opengl.GLSurfaceView
import com.google.ar.core.Coordinates2d
import com.google.ar.core.Frame
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.FloatBuffer
import javax.microedition.khronos.egl.EGLConfig
import javax.microedition.khronos.opengles.GL10

/**
 * Lightweight OpenGL ES 2.0 renderer drawing ARCore's external camera texture (`OES`)
 * at 60 FPS so Compose Canvas can render crisp metric HUD overlays directly on top.
 */
class ArCameraGlRenderer(
  private val sessionManager: ArRoomSessionManager,
) : GLSurfaceView.Renderer {

  private var programId: Int = 0
  private var cameraTextureId: Int = -1
  private var positionAttrib: Int = -1
  private var texCoordAttrib: Int = -1
  private var hasInitializedUv: Boolean = false

  private val quadCoords: FloatBuffer = createFloatBuffer(
    floatArrayOf(
      -1.0f, -1.0f,
      1.0f, -1.0f,
      -1.0f, 1.0f,
      1.0f, 1.0f,
    ),
  )

  private val quadNdcCoords: FloatBuffer = createFloatBuffer(
    floatArrayOf(
      -1.0f, -1.0f,
      1.0f, -1.0f,
      -1.0f, 1.0f,
      1.0f, 1.0f,
    ),
  )

  private val transformedTexCoords: FloatBuffer = createFloatBuffer(FloatArray(8))

  override fun onSurfaceCreated(gl: GL10?, config: EGLConfig?) {
    GLES20.glClearColor(0.05f, 0.07f, 0.09f, 1.0f)

    val textures = IntArray(1)
    GLES20.glGenTextures(1, textures, 0)
    cameraTextureId = textures[0]
    GLES20.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, cameraTextureId)
    GLES20.glTexParameteri(
      GLES11Ext.GL_TEXTURE_EXTERNAL_OES,
      GLES20.GL_TEXTURE_WRAP_S,
      GLES20.GL_CLAMP_TO_EDGE,
    )
    GLES20.glTexParameteri(
      GLES11Ext.GL_TEXTURE_EXTERNAL_OES,
      GLES20.GL_TEXTURE_WRAP_T,
      GLES20.GL_CLAMP_TO_EDGE,
    )
    GLES20.glTexParameteri(
      GLES11Ext.GL_TEXTURE_EXTERNAL_OES,
      GLES20.GL_TEXTURE_MIN_FILTER,
      GLES20.GL_LINEAR,
    )
    GLES20.glTexParameteri(
      GLES11Ext.GL_TEXTURE_EXTERNAL_OES,
      GLES20.GL_TEXTURE_MAG_FILTER,
      GLES20.GL_LINEAR,
    )

    programId = buildProgram(VERTEX_SHADER, FRAGMENT_SHADER)
    positionAttrib = GLES20.glGetAttribLocation(programId, "a_Position")
    texCoordAttrib = GLES20.glGetAttribLocation(programId, "a_TexCoord")
    hasInitializedUv = false

    sessionManager.attachCameraTexture(cameraTextureId)
  }

  override fun onSurfaceChanged(gl: GL10?, width: Int, height: Int) {
    GLES20.glViewport(0, 0, width, height)
    sessionManager.onViewportChanged(width, height)
  }

  override fun onDrawFrame(gl: GL10?) {
    GLES20.glClear(GLES20.GL_COLOR_BUFFER_BIT or GLES20.GL_DEPTH_BUFFER_BIT)

    val frame = sessionManager.updateFrameOnGlThread() ?: return
    if (frame.hasDisplayGeometryChanged() || !hasInitializedUv) {
      updateTextureCoordinates(frame)
      hasInitializedUv = true
    }

    if (programId == 0 || cameraTextureId < 0 || positionAttrib < 0 || texCoordAttrib < 0) return

    GLES20.glDisable(GLES20.GL_DEPTH_TEST)
    GLES20.glDepthMask(false)

    GLES20.glUseProgram(programId)
    GLES20.glActiveTexture(GLES20.GL_TEXTURE0)
    GLES20.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, cameraTextureId)

    quadCoords.position(0)
    GLES20.glVertexAttribPointer(positionAttrib, 2, GLES20.GL_FLOAT, false, 0, quadCoords)
    GLES20.glEnableVertexAttribArray(positionAttrib)

    transformedTexCoords.position(0)
    GLES20.glVertexAttribPointer(texCoordAttrib, 2, GLES20.GL_FLOAT, false, 0, transformedTexCoords)
    GLES20.glEnableVertexAttribArray(texCoordAttrib)

    GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP, 0, 4)

    GLES20.glDisableVertexAttribArray(positionAttrib)
    GLES20.glDisableVertexAttribArray(texCoordAttrib)
    GLES20.glDepthMask(true)
    GLES20.glEnable(GLES20.GL_DEPTH_TEST)
  }

  private fun updateTextureCoordinates(frame: Frame) {
    try {
      quadNdcCoords.position(0)
      transformedTexCoords.position(0)
      frame.transformCoordinates2d(
        Coordinates2d.OPENGL_NORMALIZED_DEVICE_COORDINATES,
        quadNdcCoords,
        Coordinates2d.TEXTURE_NORMALIZED,
        transformedTexCoords,
      )
    } catch (_: Throwable) {
      // Transient coordinate transform error; retry on the next frame.
    }
  }

  private fun buildProgram(vertexSrc: String, fragmentSrc: String): Int {
    val vs = compileShader(GLES20.GL_VERTEX_SHADER, vertexSrc)
    val fs = compileShader(GLES20.GL_FRAGMENT_SHADER, fragmentSrc)
    val program = GLES20.glCreateProgram()
    GLES20.glAttachShader(program, vs)
    GLES20.glAttachShader(program, fs)
    GLES20.glLinkProgram(program)
    val status = IntArray(1)
    GLES20.glGetProgramiv(program, GLES20.GL_LINK_STATUS, status, 0)
    GLES20.glDeleteShader(vs)
    GLES20.glDeleteShader(fs)
    return if (status[0] == GLES20.GL_TRUE) {
      program
    } else {
      GLES20.glDeleteProgram(program)
      0
    }
  }

  private fun compileShader(type: Int, source: String): Int {
    val shader = GLES20.glCreateShader(type)
    GLES20.glShaderSource(shader, source)
    GLES20.glCompileShader(shader)
    val status = IntArray(1)
    GLES20.glGetShaderiv(shader, GLES20.GL_COMPILE_STATUS, status, 0)
    if (status[0] != GLES20.GL_TRUE) {
      GLES20.glDeleteShader(shader)
      return 0
    }
    return shader
  }

  private fun createFloatBuffer(values: FloatArray): FloatBuffer =
    ByteBuffer.allocateDirect(values.size * 4)
      .order(ByteOrder.nativeOrder())
      .asFloatBuffer()
      .apply {
        put(values)
        position(0)
      }

  companion object {
    private const val VERTEX_SHADER = """
      attribute vec4 a_Position;
      attribute vec2 a_TexCoord;
      varying vec2 v_TexCoord;
      void main() {
        gl_Position = a_Position;
        v_TexCoord = a_TexCoord;
      }
    """

    private const val FRAGMENT_SHADER = """
      #extension GL_OES_EGL_image_external : require
      precision mediump float;
      varying vec2 v_TexCoord;
      uniform samplerExternalOES s_Texture;
      void main() {
        gl_FragColor = texture2D(s_Texture, v_TexCoord);
      }
    """
  }
}
