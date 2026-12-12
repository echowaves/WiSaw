import { useAtom } from 'jotai'
import React, { useEffect, useState } from 'react'

import {
  Alert,
  Keyboard,
  Text,
  TouchableWithoutFeedback,
  View
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

import * as Haptics from 'expo-haptics'
import { Storage } from 'expo-storage'
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller'
import { showInfoToast } from '../../utils/showToast'
import showErrorToast from '../../utils/showErrorToast'
import showConfirmAlert from '../../utils/showConfirmAlert'

import FontAwesome5 from '@react-native-vector-icons/fontawesome5'

import zxcvbn from '../../zxcvbn'
import { fa5IconStyle } from '../../utils/fa5IconStyle'

import * as STATE from '../../state'
import { getTheme } from '../../theme/sharedStyles'

import useToastTopOffset from '../../hooks/useToastTopOffset'

import Button from '../../components/ui/Button'
import EmptyStateCard from '../../components/EmptyStateCard'
import { emitIdentityChange } from '../../events/identityChangeBus'
import * as reducer from './reducer'

// Import extracted components
import ActionRow from './components/ActionRow'
import IdentityProfileCard from './components/IdentityProfileCard'
import NicknameInputField from './components/NicknameInputField'
import PasswordStrengthIndicator from './components/PasswordStrengthIndicator'
import PrivacyExplainerView from './components/PrivacyExplainerView'
import PrivacyNoticeCard from './components/PrivacyNoticeCard'
import SecretInputField from './components/SecretInputField'

// Import utilities
import { getStyles } from './styles'
import { validateAllFields, validateNickname, minNickNameLength } from './utils/validation'

const SecretScreen = () => {
  const [uuid, setUuid] = useAtom(STATE.uuid)
  const [, setNickName] = useAtom(STATE.nickName)
  const [isDarkMode] = useAtom(STATE.isDarkMode)
  const [netAvailable] = useAtom(STATE.netAvailable)

  const toastTopOffset = useToastTopOffset()

  const theme = getTheme(isDarkMode)

   // Get safe area view style for proper status bar handling on Android


  const [nickNameEntered, setNickNameEntered] = useState(false)
  const [nickNameText, setNickNameText] = useState('')

  const [oldSecret, setOldSecret] = useState('')

  const [secret, setSecret] = useState('')
  const [secretConfirm, setSecretConfirm] = useState('')
  const [strength, setStrength] = useState(0)
  const [canSubmit, setCanSubmit] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [showOldPassword, setShowOldPassword] = useState(false)

  const [showChangeSecret, setShowChangeSecret] = useState(false)
  const [showResetSecret, setShowResetSecret] = useState(false)
  const [showVerifyIdentity, setShowVerifyIdentity] = useState(false)

  const [hasSeenExplainer, setHasSeenExplainer] = useState(true) // default true to avoid flash

  const [errorsMap, setErrorsMap] = useState(new Map())


  const resetFields = async () => {
    const nnn = await reducer.getStoredNickName()
    setNickNameText(nnn)
    setNickNameEntered(nnn.length > 0)
    setOldSecret('')
    setSecret('')
    setSecretConfirm('')
    setShowChangeSecret(false)
    setShowResetSecret(false)
    setShowVerifyIdentity(false)
   }

  // Opening one form closes the others — the shared secret field cannot
  // serve two open forms at once.
  const toggleChangeSecret = () => {
    setShowChangeSecret((v) => !v)
    setShowResetSecret(false)
    setShowVerifyIdentity(false)
  }

  const toggleResetSecret = () => {
    setShowResetSecret((v) => !v)
    setShowChangeSecret(false)
    setShowVerifyIdentity(false)
    setOldSecret('')
    setSecret('')
    setSecretConfirm('')
   }

  const toggleVerifyIdentity = () => {
    setShowVerifyIdentity((v) => !v)
    setShowChangeSecret(false)
    setShowResetSecret(false)
    setOldSecret('')
    setSecret('')
    setSecretConfirm('')
   }

  // Forgotten-secret reset (plan-reset-secret-with-secret-param): the server
  // authorizes by this device's live attestation — no old secret anywhere. The
  // device keeps its uuid + nick; the new secret is human-held from here on.
  const handleResetSubmit = async () => {
    if (isSubmitting) return

    setIsSubmitting(true)
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)

    try {
      const result = await reducer.resetSecret({
        uuid,
        nickName: nickNameText,
        secret,
        topOffset: toastTopOffset
      })
      setNickName(result.nickName)
      setUuid(result.uuid)

      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      showInfoToast('Success! 🎉', {
        text2: 'Your secret has been reset. Remember it — no one can recover it.',
        topOffset: toastTopOffset
       })

      await resetFields()
      emitIdentityChange()
     } catch (error) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
      showErrorToast({
        title: 'Reset Failed',
        message: error.message ?? 'Unable to reset your secret. Please try again.',
        topOffset: toastTopOffset
       })
     } finally {
      setIsSubmitting(false)
     }
   }
  // Pre-attestation identity re-verification (plan-verify-identity-migration): proves
  // this device carries the identity to the backend so silent launch attestation can
  // work again. The server is the oracle — no confirm field, no strength gate (an
  // existing secret may legitimately predate both).
  const handleVerifySubmit = async () => {
    if (isSubmitting) return

    setIsSubmitting(true)
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)

    try {
      await reducer.verifyIdentity({
        uuid,
        nickName: nickNameText,
        secret,
        topOffset: toastTopOffset
      })

      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      showInfoToast('Success! 🎉', {
        text2: 'Identity verified — device attestation re-enabled.',
        topOffset: toastTopOffset
       })

      await resetFields()
     } catch (error) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
      showErrorToast({
        title: 'Verification Failed',
        message: error.message ?? 'Unable to verify your identity. Please try again.',
        topOffset: toastTopOffset
       })
     } finally {
      setIsSubmitting(false)
     }
   }

  const handleSubmit = async () => {
    if (isSubmitting) return

    setIsSubmitting(true)
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)

    let result
    try {
      if (nickNameEntered) {
        result = await reducer.updateSecret({
          nickName: nickNameText,
          oldSecret,
          secret,
          uuid,
          topOffset: toastTopOffset
         })
       } else {
        result = await reducer.registerSecret({
          secret,
          topOffset: toastTopOffset,
          nickName: nickNameText,
          uuid
         })
        }
      setNickName(nickNameText)
      setUuid(result.uuid)

      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      showInfoToast('Success! 🎉', {
        text2: nickNameEntered ? 'Your secret has been updated.' : 'Identity attached to this device.',
        topOffset: toastTopOffset
       })

      await resetFields()
      emitIdentityChange()
     } catch (error) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)

       // Parse error message for more specific feedback
      let errorTitle = 'Error'
      let errorMessage = 'Failed to save your identity. Please try again.'

      if (error.message) {
        if (error.message.includes('network') || error.message.includes('Network')) {
          errorTitle = 'Connection Error'
          errorMessage = 'Please check your internet connection and try again.'
         } else if (error.message.includes('invalid') || error.message.includes('Invalid')) {
          errorTitle = 'Invalid Data'
          errorMessage = 'Please check your information and try again.'
         } else if (error.message.includes('exists') || error.message.includes('duplicate')) {
          errorTitle = 'Name Already Taken'
          errorMessage = 'This nickname is already in use. Please choose a different one.'
         } else if (
          error.message.includes('unauthorized') ||
          error.message.includes('Unauthorized')
         ) {
          errorTitle = 'Authentication Error'
          errorMessage = 'Your current secret is incorrect. Please verify and try again.'
         } else {
          errorMessage = error.message
         }
       }

      showErrorToast({
        title: errorTitle,
        message: errorMessage,
        topOffset: toastTopOffset
      })
     } finally {
      setIsSubmitting(false)
     }
   }

  useEffect(() => {
    resetFields()
   }, [])

   // Check if user has seen privacy explainer
  useEffect(() => {
    const checkExplainer = async () => {
      try {
        const seen = await Storage.getItem({ key: 'identityPrivacyExplainerSeen' })
        setHasSeenExplainer(!!seen)
       } catch { /* noop */ }
     }
    checkExplainer()
   }, [])

  const handleDismissExplainer = async () => {
    setHasSeenExplainer(true)
    try {
      await Storage.setItem({ key: 'identityPrivacyExplainerSeen', value: 'true' })
     } catch { /* noop */ }
   }

   // Calculate password strength
  useEffect(() => {
    try {
      setStrength(zxcvbn(secret).score) // from 0 to 4
     } catch (error) {
      setStrength(0)
     }
   }, [secret])

   // Validate all fields
  useEffect(() => {
    const errors = validateAllFields(nickNameText, secret, secretConfirm, strength)
    setErrorsMap(errors)
   }, [nickNameText, secret, secretConfirm, strength])

  useEffect(() => {
    if (errorsMap.size === 0 && secret.length > 0) {
      setCanSubmit(true)
     } else {
      setCanSubmit(false)
     }
   }, [errorsMap])

  const styles = getStyles(theme)

  // Verify-form gate: valid nickname + a secret of at least the minimum length.
  // Deliberately no confirm-match or strength check — the server matches the
  // stored secret, and an existing secret may predate both rules.
  const canVerify = !validateNickname(nickNameText) && secret.length >= minNickNameLength

  const handleReset = async () => {
    showConfirmAlert(
       'Detach Identity from This Device?',
       'This removes your identity from this device only. Your nickname and secret still work — you can re-attach here or on any other device anytime, as long as you remember them.\n\nIf you forget your nickname or secret, no one can recover them — including us.',
       async () => {
         await reducer.detachIdentity({ topOffset: toastTopOffset })
         setNickName('')
         await resetFields()
         emitIdentityChange()
         showInfoToast('Identity detached', { text2: 'Enter your nickname and secret to re-attach', topOffset: toastTopOffset })
       },
       { destructiveText: 'Detach' }
     )
   }

  if (!netAvailable) {
    return (
        <SafeAreaView style={styles.container}>
         <View style={{ flex: 1, justifyContent: 'center', paddingHorizontal: 20 }}>
           <EmptyStateCard
             icon='wifi-off'
             iconType='MaterialIcons'
             title='No Internet Connection'
             subtitle='Identity management requires an internet connection. Please check your connection and try again.'
            />
         </View>
       </SafeAreaView>
     )
   }

   // ── Active Identity View ──
  if (nickNameEntered) {
    return (
        <SafeAreaView style={styles.container}>
         <TouchableWithoutFeedback onPress={Keyboard.dismiss}>
           <KeyboardAwareScrollView
             style={styles.scrollView}
             contentContainerStyle={styles.contentContainer}
             showsVerticalScrollIndicator={false}
             keyboardShouldPersistTaps='handled'
             contentInsetAdjustmentBehavior='automatic'
             bottomOffset={20}
            >
              <View>
                <IdentityProfileCard nickName={nickNameText} theme={theme} />

                <View style={styles.actionsContainer}>
                  <ActionRow
                   icon='key'
                   label='Change Secret'
                   onPress={toggleChangeSecret}
                   theme={theme}
                   />

                  {showChangeSecret && (
                    <View style={styles.formCard}>
                      <SecretInputField
                       placeholder='Current secret'
                       value={oldSecret}
                       onChangeText={setOldSecret}
                       showPassword={showOldPassword}
                       setShowPassword={setShowOldPassword}
                       theme={theme}
                       leftIconName='key'
                       />

                      <SecretInputField
                       placeholder='New secret'
                       value={secret}
                       onChangeText={setSecret}
                       showPassword={showPassword}
                       setShowPassword={setShowPassword}
                       theme={theme}
                       />

                      {secret.length > 0 && (
                        <PasswordStrengthIndicator
                         strength={strength}
                         theme={theme}
                         errorMessage={errorsMap.get('secret')}
                         />
                       )}

                      <SecretInputField
                       placeholder='Confirm secret'
                       value={secretConfirm}
                       onChangeText={setSecretConfirm}
                       showPassword={showConfirmPassword}
                       setShowPassword={setShowConfirmPassword}
                       theme={theme}
                       errorMessage={errorsMap.get('secretConfirm')}
                       leftIconName='check-circle'
                       />

                      <Button
                       title={isSubmitting ? 'Updating...' : 'Update Secret'}
                       icon={
                          <FontAwesome5
                           name={isSubmitting ? 'hourglass' : 'edit'}                            iconStyle='regular'                           size={18}
                           color='white'
                           style={{ marginRight: 8 }}
                           />
                         }
                       size='lg'
                       buttonStyle={[styles.submitButton, !canSubmit && styles.submitButtonDisabled]}
                       titleStyle={styles.submitButtonTitle}
                       onPress={handleSubmit}
                       disabled={!canSubmit || isSubmitting}
                       loading={isSubmitting}
                       />
                    </View>
                  )}

                  <View style={{ height: 12 }} />

                  <ActionRow
                   icon='question-circle'
                   label='Forgot Secret? Reset'
                   onPress={toggleResetSecret}
                   theme={theme}
                   />

                  {showResetSecret && (
                    <View style={styles.formCard}>
                      <Text style={styles.resetFormHint}>
                       Forgot your secret? Proof this device owns the identity (via platform attestation) replaces the secret — no old secret needed. Your nickname is prefilled.
                      </Text>

                      <NicknameInputField
                       value={nickNameText}
                       onChangeText={setNickNameText}
                       disabled={false}
                       theme={theme}
                       errorMessage={errorsMap.get('nickName')}
                       />

                      <SecretInputField
                       placeholder='New secret'
                       value={secret}
                       onChangeText={setSecret}
                       showPassword={showPassword}
                       setShowPassword={setShowPassword}
                       theme={theme}
                       />

                      {secret.length > 0 && (
                        <PasswordStrengthIndicator
                         strength={strength}
                         theme={theme}
                         errorMessage={errorsMap.get('secret')}
                         />
                       )}

                      <SecretInputField
                       placeholder='Confirm secret'
                       value={secretConfirm}
                       onChangeText={setSecretConfirm}
                       showPassword={showConfirmPassword}
                       setShowPassword={setShowConfirmPassword}
                       theme={theme}
                       errorMessage={errorsMap.get('secretConfirm')}
                       leftIconName='check-circle'
                       />

                      <Button
                       title={isSubmitting ? 'Resetting...' : 'Reset Secret'}
                       icon={
                          <FontAwesome5
                           name={isSubmitting ? 'hourglass' : 'unlock-alt'}                            iconStyle='regular'                           size={18}
                           color='white'
                           style={{ marginRight: 8 }}
                           />
                         }
                       size='lg'
                       buttonStyle={[styles.submitButton, !canSubmit && styles.submitButtonDisabled]}
                       titleStyle={styles.submitButtonTitle}
                       onPress={handleResetSubmit}
                       disabled={!canSubmit || isSubmitting}
                       loading={isSubmitting}
                       />
                    </View>
                  )}

                  <View style={{ height: 12 }} />

                  <ActionRow
                   icon='check-circle'
                   label='Re-verify Identity'
                   onPress={toggleVerifyIdentity}
                   theme={theme}
                   />

                  {showVerifyIdentity && (
                    <View style={styles.formCard}>
                      <Text style={styles.resetFormHint}>
                       Identities created before device attestation cannot attest silently. Enter your nickname and current secret to prove this device carries your identity — the server then vouches it for attestation. Nothing about your secret is stored or changed.
                      </Text>

                      <NicknameInputField
                       value={nickNameText}
                       onChangeText={setNickNameText}
                       disabled={false}
                       theme={theme}
                       errorMessage={errorsMap.get('nickName')}
                       />

                      <SecretInputField
                       placeholder='Current secret'
                       value={secret}
                       onChangeText={setSecret}
                       showPassword={showPassword}
                       setShowPassword={setShowPassword}
                       theme={theme}
                       />

                      <Button
                       title={isSubmitting ? 'Verifying...' : 'Verify Identity'}
                       icon={
                          <FontAwesome5
                           name={isSubmitting ? 'hourglass' : 'check-circle'}                            iconStyle='regular'                           size={18}
                           color='white'
                           style={{ marginRight: 8 }}
                           />
                         }
                       size='lg'
                       buttonStyle={[styles.submitButton, !canVerify && styles.submitButtonDisabled]}
                       titleStyle={styles.submitButtonTitle}
                       onPress={handleVerifySubmit}
                       disabled={!canVerify || isSubmitting}
                       loading={isSubmitting}
                       />
                    </View>
                  )}

                  <View style={{ height: 12 }} />

                  <ActionRow
                   icon='unlink'
                   label='Detach from This Device'
                   onPress={handleReset}
                   destructive
                   theme={theme}
                   />
                </View>

                <PrivacyNoticeCard theme={theme} />
              </View>
            </KeyboardAwareScrollView>
         </TouchableWithoutFeedback>
       </SafeAreaView>
     )
   }

   // ── No Identity — Privacy Explainer Gate ──
  if (!hasSeenExplainer) {
    return (
        <SafeAreaView style={styles.container}>
         <PrivacyExplainerView theme={theme} onDismiss={handleDismissExplainer} />
       </SafeAreaView>
     )
   }

   // ── No Identity — Creation Flow ──
  return (
      <SafeAreaView style={styles.container}>
       <TouchableWithoutFeedback onPress={Keyboard.dismiss}>
         <KeyboardAwareScrollView
           style={styles.scrollView}
           contentContainerStyle={styles.contentContainer}
           showsVerticalScrollIndicator={false}
           keyboardShouldPersistTaps='handled'
           contentInsetAdjustmentBehavior='automatic'
           bottomOffset={20}
          >
            <View>
              <View style={styles.creationHeader}>
                <View style={styles.creationIconContainer}>
                  <FontAwesome5 name='user-shield' iconStyle='solid' size={40} color='#EA5E3D' />
                </View>
                <Text style={styles.creationTitle}>Attach Identity to This Device</Text>
                <Text style={styles.creationSubtitle}>
                 Enter a nickname and secret. New here? We'll create your identity. Returning on a new device? We'll reconnect you to your existing one — same nickname and secret work anywhere.
                </Text>
              </View>

              <View style={styles.formCard}>
                <NicknameInputField
                 value={nickNameText}
                 onChangeText={setNickNameText}
                 disabled={false}
                 theme={theme}
                 errorMessage={errorsMap.get('nickName')}
                 />

                <SecretInputField
                 placeholder='New secret'
                 value={secret}
                 onChangeText={setSecret}
                 showPassword={showPassword}
                 setShowPassword={setShowPassword}
                 theme={theme}
                 />

                {secret.length > 0 && (
                  <PasswordStrengthIndicator
                   strength={strength}
                   theme={theme}
                   errorMessage={errorsMap.get('secret')}
                   />
                 )}

                <SecretInputField
                 placeholder='Confirm secret'
                 value={secretConfirm}
                 onChangeText={setSecretConfirm}
                 showPassword={showConfirmPassword}
                 setShowPassword={setShowConfirmPassword}
                 theme={theme}
                 errorMessage={errorsMap.get('secretConfirm')}
                 leftIconName='check-circle'
                 />
              </View>

              <Button
               title={isSubmitting ? 'Attaching...' : 'Attach Identity'}
               icon={
                  <FontAwesome5
                   name={isSubmitting ? 'hourglass' : 'link'}                    iconStyle={fa5IconStyle(isSubmitting ? 'hourglass' : 'link')}                   size={18}
                   color='white'
                   style={{ marginRight: 8 }}
                   />
                 }
               size='lg'
               buttonStyle={[styles.submitButton, !canSubmit && styles.submitButtonDisabled]}
               titleStyle={styles.submitButtonTitle}
               onPress={handleSubmit}
               disabled={!canSubmit || isSubmitting}
               loading={isSubmitting}
               />

              <PrivacyNoticeCard theme={theme} />
            </View>
          </KeyboardAwareScrollView>
       </TouchableWithoutFeedback>
     </SafeAreaView>
   )
 }
export default SecretScreen
