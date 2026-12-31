# Enable Google and Apple sign-in

Email registration and sign-in work independently. The account page enables each additional provider when the production Worker has all of its settings. Use the published domain, `dragonballocg.com`. Preview hosts keep the provider buttons disabled.

## Google

In Google Cloud, configure an OAuth web application for the site and authorize this exact redirect URI.

```
https://dragonballocg.com/api/auth/oauth/callback/google
```

Store the client ID as `GOOGLE_CLIENT_ID` and the client secret as `GOOGLE_CLIENT_SECRET`.

## Apple

In Apple Developer, enable Sign in with Apple, associate the web Services ID with the primary App ID, and add `dragonballocg.com` and this return URL.

```
https://dragonballocg.com/api/auth/oauth/callback/apple
```

Use the web Services ID for `APPLE_CLIENT_ID`. Set `APPLE_TEAM_ID` to the team ID, `APPLE_KEY_ID` to the Sign in with Apple key ID, and `APPLE_PRIVATE_KEY` to the complete PKCS#8 PEM contents of the matching .p8 file including the header and footer.

## Activate and check

1. In Cloudflare Workers & Pages, open **dragonball → Settings → Variables and Secrets**. Use **Secret** for the settings above. Keep credentials out of Git, tickets, screenshots and chat.
2. Deploy the updated Worker configuration. Check [provider availability](https://dragonballocg.com/api/auth/providers). The corresponding `google` or `apple` value should be `true`. This checks configuration presence only.
3. Use a test identity on the [Sign Up page](https://dragonballocg.com/account/?mode=register). Complete provider consent, choose a display name and store the recovery code securely. Sign out and sign in again with the same provider. Verify cancellation returns to the account chooser.

Existing password accounts should continue to use their password. A matching email alone never links a provider to an existing account.
