import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useColorScheme,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BrandColors, Colors, Fonts } from '@/constants/theme';
import {
  api,
  API_BASE_URL,
  clearAuthSession,
  loadStoredSession,
  saveAuthSession,
} from '@/services/api';
import type { User } from '@/types';

type AuthMode = 'login' | 'register';
type FocusedField = 'name' | 'email' | 'password' | null;

export default function AuthScreen() {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === 'dark';
  const palette = Colors[isDark ? 'dark' : 'light'];

  const [user, setUser] = useState<User | null>(null);
  const [mode, setMode] = useState<AuthMode>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [focusedField, setFocusedField] = useState<FocusedField>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const emailInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const passwordInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  // Restore stored session on launch and verify/refresh tokens with FastAPI
  useEffect(() => {
    let mounted = true;
    (async () => {
      const stored = await loadStoredSession();
      if (!mounted) return;
      if (stored.user) {
        setUser(stored.user);
      }
      if (stored.accessToken || stored.refreshToken) {
        try {
          const freshUser = await api.auth.getCurrentUser();
          if (mounted) {
            setUser(freshUser);
          }
        } catch {
          if (mounted) {
            await clearAuthSession();
            setUser(null);
          }
        }
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  const switchMode = (nextMode: AuthMode) => {
    if (nextMode === mode) return;
    setMode(nextMode);
    setError(null);
  };

  const handleSubmit = async () => {
    setError(null);

    const trimmedEmail = email.trim();
    const trimmedName = name.trim();

    if (mode === 'register' && !trimmedName) {
      setError('Enter your name to create an account.');
      return;
    }

    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setError('Enter a valid email address.');
      return;
    }

    if (!password || password.length < 4) {
      setError('Enter your password (at least 4 characters).');
      return;
    }

    setLoading(true);
    try {
      if (mode === 'register') {
        const res = await api.auth.register(trimmedName, trimmedEmail, password);
        await saveAuthSession(res.access_token, res.refresh_token, res.user);
        setUser(res.user);
      } else {
        const res = await api.auth.login(trimmedEmail, password);
        const loggedInUser = res.user ?? (await api.auth.getCurrentUser());
        await saveAuthSession(res.access_token, res.refresh_token, loggedInUser);
        setUser(loggedInUser);
      }
      setPassword('');
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : 'Authentication failed. Check your credentials and try again.';
      setError(message);
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = async () => {
    await clearAuthSession();
    setUser(null);
    setPassword('');
    setError(null);
  };

  return (
    <View style={[styles.root, { backgroundColor: palette.background }]}>
      {/* Top Virginia Tech two-tone structural bar */}
      <View style={styles.topBar}>
        <View style={styles.topBarMaroon} />
        <View style={styles.topBarOrange} />
      </View>

      <SafeAreaView style={styles.safeArea}>
        <KeyboardAvoidingView
          style={styles.keyboardAvoid}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}>
            <View style={styles.contentColumn}>
              {/* Brand Header */}
              <View style={styles.headerBlock}>
                <View style={styles.eyebrowRow}>
                  <View style={styles.holdMarker}>
                    <View style={styles.holdMarkerInner} />
                  </View>
                  <Text style={[styles.eyebrowText, { color: palette.textSecondary }]}>
                    VIRGINIA TECH VENTURE OUT BOULDERING
                  </Text>
                </View>

                <Text style={styles.wordmark}>
                  <Text
                    style={{
                      color: isDark ? '#F7F3EF' : BrandColors.maroon,
                    }}>
                    Hokie
                  </Text>
                  <Text style={{ color: BrandColors.orange }}>Send</Text>
                </Text>

                <Text style={[styles.tagline, { color: palette.textSecondary }]}>
                  Log your sends, watch beta from the wall, and track your progression across sets.
                </Text>
              </View>

              {user ? (
                /* Signed-In Confirmation Card */
                <View
                  style={[
                    styles.card,
                    {
                      backgroundColor: palette.surface,
                      borderColor: palette.border,
                    },
                  ]}>
                  <View style={styles.sessionHeader}>
                    <View style={styles.statusBadge}>
                      <View style={styles.statusDot} />
                      <Text style={styles.statusBadgeText}>SIGNED IN</Text>
                    </View>
                    <Text style={[styles.rolePill, { color: BrandColors.orange }]}>
                      {user.role.toUpperCase()}
                    </Text>
                  </View>

                  <Text style={[styles.welcomeName, { color: palette.text }]}>{user.name}</Text>
                  <Text style={[styles.welcomeEmail, { color: palette.textSecondary }]}>
                    {user.email}
                  </Text>

                  <View
                    style={[
                      styles.divider,
                      {
                        backgroundColor: palette.border,
                      },
                    ]}
                  />

                  <Text style={[styles.sessionHint, { color: palette.textSecondary }]}>
                    Connected to HokieSend as climber #{user.user_id}. Your session token is active
                    and ready for logging sends.
                  </Text>

                  <Pressable
                    onPress={handleLogout}
                    style={({ pressed }) => [
                      styles.secondaryButton,
                      {
                        borderColor: palette.border,
                        backgroundColor: pressed ? palette.backgroundElement : 'transparent',
                      },
                    ]}>
                    <Text style={[styles.secondaryButtonText, { color: palette.text }]}>
                      Sign Out
                    </Text>
                  </Pressable>
                </View>
              ) : (
                /* Sign In / Register Card */
                <View
                  style={[
                    styles.card,
                    {
                      backgroundColor: palette.surface,
                      borderColor: palette.border,
                    },
                  ]}>
                  {/* Mode Switcher */}
                  <View
                    style={[
                      styles.modeTrack,
                      {
                        backgroundColor: palette.backgroundElement,
                      },
                    ]}>
                    <Pressable
                      onPress={() => switchMode('login')}
                      style={[
                        styles.modeTab,
                        mode === 'login' && [
                          styles.modeTabActive,
                          {
                            backgroundColor: palette.surface,
                          },
                        ],
                      ]}>
                      <Text
                        style={[
                          styles.modeTabText,
                          {
                            color: mode === 'login' ? palette.text : palette.textSecondary,
                            fontWeight: mode === 'login' ? '700' : '500',
                          },
                        ]}>
                        Sign In
                      </Text>
                      {mode === 'login' && <View style={styles.modeIndicator} />}
                    </Pressable>

                    <Pressable
                      onPress={() => switchMode('register')}
                      style={[
                        styles.modeTab,
                        mode === 'register' && [
                          styles.modeTabActive,
                          {
                            backgroundColor: palette.surface,
                          },
                        ],
                      ]}>
                      <Text
                        style={[
                          styles.modeTabText,
                          {
                            color: mode === 'register' ? palette.text : palette.textSecondary,
                            fontWeight: mode === 'register' ? '700' : '500',
                          },
                        ]}>
                        Register
                      </Text>
                      {mode === 'register' && <View style={styles.modeIndicator} />}
                    </Pressable>
                  </View>

                  {/* Error Callout */}
                  {error && (
                    <View
                      style={[
                        styles.errorBox,
                        {
                          backgroundColor: isDark
                            ? BrandColors.errorBgDark
                            : BrandColors.errorBgLight,
                        },
                      ]}>
                      <Text style={styles.errorText}>{error}</Text>
                    </View>
                  )}

                  {/* Form Fields */}
                  <View style={styles.formFields}>
                    {mode === 'register' && (
                      <View style={styles.fieldGroup}>
                        <Text style={[styles.fieldLabel, { color: palette.textSecondary }]}>
                          FULL NAME
                        </Text>
                        <TextInput
                          value={name}
                          onChangeText={setName}
                          onFocus={() => setFocusedField('name')}
                          onBlur={() => setFocusedField((prev) => (prev === 'name' ? null : prev))}
                          placeholder="Hokie Bird"
                          placeholderTextColor={isDark ? '#5E5450' : '#A69B95'}
                          autoCapitalize="words"
                          autoCorrect={false}
                          returnKeyType="next"
                          onSubmitEditing={() => emailInputRef.current?.focus()}
                          style={[
                            styles.input,
                            {
                              color: palette.text,
                              backgroundColor: palette.inputBg,
                              borderColor:
                                focusedField === 'name' ? BrandColors.orange : palette.border,
                            },
                          ]}
                        />
                      </View>
                    )}

                    <View style={styles.fieldGroup}>
                      <View style={styles.labelRow}>
                        <Text style={[styles.fieldLabel, { color: palette.textSecondary }]}>
                          EMAIL ADDRESS
                        </Text>
                        <Text style={[styles.fieldHint, { color: BrandColors.orange }]}>
                          @vt.edu or personal
                        </Text>
                      </View>
                      <TextInput
                        ref={emailInputRef}
                        value={email}
                        onChangeText={setEmail}
                        onFocus={() => setFocusedField('email')}
                        onBlur={() => setFocusedField((prev) => (prev === 'email' ? null : prev))}
                        placeholder="hokie@vt.edu"
                        placeholderTextColor={isDark ? '#5E5450' : '#A69B95'}
                        keyboardType="email-address"
                        autoCapitalize="none"
                        autoCorrect={false}
                        autoComplete="email"
                        returnKeyType="next"
                        onSubmitEditing={() => passwordInputRef.current?.focus()}
                        style={[
                          styles.input,
                          {
                            color: palette.text,
                            backgroundColor: palette.inputBg,
                            borderColor:
                              focusedField === 'email' ? BrandColors.orange : palette.border,
                          },
                        ]}
                      />
                    </View>

                    <View style={styles.fieldGroup}>
                      <Text style={[styles.fieldLabel, { color: palette.textSecondary }]}>
                        PASSWORD
                      </Text>
                      <View
                        style={[
                          styles.passwordWrapper,
                          {
                            backgroundColor: palette.inputBg,
                            borderColor:
                              focusedField === 'password' ? BrandColors.orange : palette.border,
                          },
                        ]}>
                        <TextInput
                          ref={passwordInputRef}
                          value={password}
                          onChangeText={setPassword}
                          onFocus={() => setFocusedField('password')}
                          onBlur={() =>
                            setFocusedField((prev) => (prev === 'password' ? null : prev))
                          }
                          placeholder={
                            mode === 'register' ? 'Create a password' : 'Enter your password'
                          }
                          placeholderTextColor={isDark ? '#5E5450' : '#A69B95'}
                          secureTextEntry={!showPassword}
                          autoCapitalize="none"
                          autoCorrect={false}
                          returnKeyType="go"
                          onSubmitEditing={handleSubmit}
                          style={[styles.passwordInput, { color: palette.text }]}
                        />
                        <Pressable
                          onPress={() => setShowPassword((prev) => !prev)}
                          hitSlop={8}
                          style={styles.showToggle}>
                          <Text
                            style={[
                              styles.showToggleText,
                              {
                                color: showPassword ? BrandColors.orange : palette.textSecondary,
                              },
                            ]}>
                            {showPassword ? 'HIDE' : 'SHOW'}
                          </Text>
                        </Pressable>
                      </View>
                    </View>

                    {/* Primary Submit Button */}
                    <Pressable
                      onPress={handleSubmit}
                      disabled={loading}
                      style={({ pressed }) => [
                        styles.submitButton,
                        pressed && !loading && styles.submitButtonPressed,
                        loading && styles.submitButtonDisabled,
                      ]}>
                      {loading ? (
                        <View style={styles.loadingRow}>
                          <ActivityIndicator size="small" color="#FFFFFF" />
                          <Text style={styles.submitButtonText}>
                            {mode === 'register' ? 'Creating account...' : 'Signing in...'}
                          </Text>
                        </View>
                      ) : (
                        <View style={styles.submitContentRow}>
                          <Text style={styles.submitButtonText}>
                            {mode === 'register' ? 'Create Climber Account' : 'Sign In to HokieSend'}
                          </Text>
                          <View style={styles.submitArrowBadge}>
                            <Text style={styles.submitArrowText}>→</Text>
                          </View>
                        </View>
                      )}
                    </Pressable>
                  </View>

                  {/* Mode Switch Prompt */}
                  <View style={[styles.cardFooter, { borderTopColor: palette.border }]}>
                    <Text style={[styles.footerPrompt, { color: palette.textSecondary }]}>
                      {mode === 'register' ? 'Already have an account?' : 'First time at the wall?'}
                    </Text>
                    <Pressable
                      onPress={() => switchMode(mode === 'register' ? 'login' : 'register')}
                      hitSlop={6}>
                      <Text style={styles.footerLink}>
                        {mode === 'register' ? 'Sign in instead' : 'Create an account'}
                      </Text>
                    </Pressable>
                  </View>
                </View>
              )}
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  topBar: {
    flexDirection: 'row',
    height: 5,
    width: '100%',
  },
  topBarMaroon: {
    flex: 7,
    backgroundColor: BrandColors.maroon,
  },
  topBarOrange: {
    flex: 3,
    backgroundColor: BrandColors.orange,
  },
  safeArea: {
    flex: 1,
  },
  keyboardAvoid: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 22,
    paddingVertical: 28,
  },
  contentColumn: {
    width: '100%',
    maxWidth: 420,
    alignSelf: 'center',
    gap: 24,
  },
  headerBlock: {
    gap: 8,
  },
  eyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 2,
  },
  holdMarker: {
    width: 14,
    height: 14,
    backgroundColor: BrandColors.maroon,
    borderRadius: 3,
    transform: [{ rotate: '12deg' }],
    alignItems: 'center',
    justifyContent: 'center',
  },
  holdMarkerInner: {
    width: 5,
    height: 5,
    backgroundColor: BrandColors.orange,
    borderRadius: 1,
  },
  eyebrowText: {
    fontFamily: Fonts.mono,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.4,
  },
  wordmark: {
    fontSize: 40,
    fontWeight: '900',
    letterSpacing: -1.2,
    lineHeight: 44,
  },
  tagline: {
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '400',
    maxWidth: 360,
  },
  card: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 20,
    gap: 18,
  },
  modeTrack: {
    flexDirection: 'row',
    borderRadius: 10,
    padding: 4,
    gap: 4,
  },
  modeTab: {
    flex: 1,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 7,
    position: 'relative',
  },
  modeTabActive: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 2,
    elevation: 1,
  },
  modeTabText: {
    fontSize: 14,
    letterSpacing: -0.1,
  },
  modeIndicator: {
    position: 'absolute',
    bottom: 3,
    width: 22,
    height: 2.5,
    borderRadius: 2,
    backgroundColor: BrandColors.orange,
  },
  errorBox: {
    borderLeftWidth: 3,
    borderLeftColor: BrandColors.error,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 6,
  },
  errorText: {
    color: BrandColors.error,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
  },
  formFields: {
    gap: 16,
  },
  fieldGroup: {
    gap: 6,
  },
  labelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  fieldLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.9,
  },
  fieldHint: {
    fontFamily: Fonts.mono,
    fontSize: 11,
    fontWeight: '600',
  },
  input: {
    height: 48,
    borderWidth: 1.5,
    borderRadius: 9,
    paddingHorizontal: 14,
    fontSize: 15,
    fontWeight: '500',
  },
  passwordWrapper: {
    height: 48,
    borderWidth: 1.5,
    borderRadius: 9,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 14,
    paddingRight: 10,
  },
  passwordInput: {
    flex: 1,
    height: '100%',
    fontSize: 15,
    fontWeight: '500',
  },
  showToggle: {
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  showToggleText: {
    fontFamily: Fonts.mono,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.8,
  },
  submitButton: {
    height: 52,
    borderRadius: 10,
    backgroundColor: BrandColors.maroon,
    justifyContent: 'center',
    paddingHorizontal: 18,
    marginTop: 4,
    borderBottomWidth: 2,
    borderBottomColor: BrandColors.maroonDark,
  },
  submitButtonPressed: {
    backgroundColor: BrandColors.maroonDark,
  },
  submitButtonDisabled: {
    opacity: 0.65,
  },
  submitContentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  submitButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: 0.1,
  },
  submitArrowBadge: {
    backgroundColor: BrandColors.orange,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 6,
  },
  submitArrowText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
  cardFooter: {
    borderTopWidth: 1,
    paddingTop: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  footerPrompt: {
    fontSize: 13,
    fontWeight: '500',
  },
  footerLink: {
    fontSize: 13,
    fontWeight: '700',
    color: BrandColors.orange,
  },
  sessionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: BrandColors.maroonMuted,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: BrandColors.maroon,
  },
  statusBadgeText: {
    fontFamily: Fonts.mono,
    fontSize: 11,
    fontWeight: '700',
    color: BrandColors.maroon,
    letterSpacing: 0.8,
  },
  rolePill: {
    fontFamily: Fonts.mono,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.8,
  },
  welcomeName: {
    fontSize: 24,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  welcomeEmail: {
    fontSize: 14,
    marginTop: -10,
  },
  divider: {
    height: 1,
    width: '100%',
  },
  sessionHint: {
    fontSize: 13,
    lineHeight: 20,
  },
  secondaryButton: {
    height: 46,
    borderRadius: 9,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryButtonText: {
    fontSize: 14,
    fontWeight: '700',
  },
  metaFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 4,
  },
  endpointRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  endpointDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: BrandColors.orange,
  },
  endpointText: {
    fontFamily: Fonts.mono,
    fontSize: 11,
  },
  locationText: {
    fontFamily: Fonts.mono,
    fontSize: 11,
    letterSpacing: 0.8,
  },
});
