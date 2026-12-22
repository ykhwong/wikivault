# WikiVault

**WikiVault** is an AI-powered tool designed to assist with translating and drafting articles for the Korean Wikipedia. By leveraging AI technologies, WikiVault streamlines the content creation process and ensures higher translation quality.

## Features

WikiVault currently supports the following key functionalities:

- **Translation**
  Translate articles from any language edition of Wikipedia (English, French, Japanese, Chinese, and more) into Korean using advanced AI models.

- **Draft Generation**
  Quickly create high-quality draft articles in Korean to speed up Wikipedia content creation. (Currently disabled)

## Limitations

Please note the following constraints when using WikiVault:

- **Translation**
  - Source language: any Wikipedia except the Korean Wikipedia (e.g. `en`, `fr`, `ja`, `zh`)
    - The v1 interface still translates from the **English** Wikipedia only; use the v2 interface for other languages.
  - Target language: **Korean** (fixed)

- **Draft Generation**
  - Target language: **Korean** (fixed)

## Installation & Usage

For detailed instructions on how to install and run WikiVault, please refer to the `README.md` files located in the following directories:

- [`server/README.md`](./server/README.md)
- [`frontend/README.md`](./frontend/README.md)

These contain step-by-step guides for setting up both the backend and frontend components of the application.

## License

This project is licensed under the **MIT License**.
