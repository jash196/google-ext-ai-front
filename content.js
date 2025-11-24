const DEFAULT_API_BASE_URL = 'http://localhost:3000';
const BUTTON_ID = 'ai-assistant-btn';

class LocalMatrixAIAssistant {
  constructor() {
    this.authToken = null;
    this.apiBaseUrl = DEFAULT_API_BASE_URL;
    this.button = null;
    this.buttonContainer = null;
    this.dropdownToggle = null;
    this.dropdownMenu = null;
    this.continueOption = null;
    this.continueButton = null;
    this.isProcessing = false;
    this.buttonPosition = null;
    this.didDragButton = false;
    this.streamingFallback = null;
    this.activeStreamController = null;
    this.lastRenderTime = 0;
    this.renderThrottleMs = 100;
    this.lastGeneratedContent = '';
    this.lastGenerationMetadata = null;

    this.init();
    chrome.storage.onChanged.addListener(this.handleStorageChange.bind(this));
  }

  async init() {
    await this.refreshSession();
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => this.createButton());
    } else {
      this.createButton();
    }
  }

  async refreshSession() {
    try {
      const session = await this.readStorage(['auth_token', 'assistant_button_position']);
      this.authToken = session.auth_token || null;
      if (this.isValidPosition(session.assistant_button_position)) {
        this.buttonPosition = session.assistant_button_position;
      }
    } catch (error) {
      console.error('LocalMatrixAI: failed to refresh session.', error);
      this.authToken = null;
    }
  }

  handleStorageChange(changes) {
    if (changes.auth_token) {
      this.authToken = changes.auth_token.newValue || null;
    }
    if (changes.assistant_button_position && this.isValidPosition(changes.assistant_button_position.newValue)) {
      this.buttonPosition = changes.assistant_button_position.newValue;
      this.applyButtonPosition();
    }
  }

  createButton() {
    if (document.getElementById(BUTTON_ID)) return;

    const buttonContainer = document.createElement('div');
    buttonContainer.id = `${BUTTON_ID}-container`;
    Object.assign(buttonContainer.style, {
      position: 'fixed', top: '20px', left: '20px', zIndex: '10000',
      boxShadow: '0 4px 12px rgba(15,23,42,0.25)', borderRadius: '8px',
      display: 'inline-flex', gap: '0'
    });

    this.button = document.createElement('button');
    this.button.id = BUTTON_ID;
    this.button.innerHTML = 'Generate Design Inputs';
    Object.assign(this.button.style, {
      padding: '10px 16px', background: 'linear-gradient(135deg,#312e81,#4338ca)',
      color: '#fff', border: 'none', borderRadius: '8px 0 0 8px',
      fontSize: '14px', fontWeight: '600', cursor: 'grab', userSelect: 'none'
    });

    const dropdownToggle = document.createElement('button');
    dropdownToggle.innerHTML = '▼';
    Object.assign(dropdownToggle.style, {
      padding: '10px 12px', background: 'linear-gradient(135deg,#312e81,#4338ca)',
      color: '#fff', border: 'none', borderLeft: '1px solid rgba(255,255,255,0.2)',
      borderRadius: '0 8px 8px 0', fontSize: '10px', cursor: 'pointer'
    });

    const dropdownMenu = document.createElement('div');
    Object.assign(dropdownMenu.style, {
      position: 'absolute', top: '100%', left: '0', marginTop: '4px',
      minWidth: '220px', background: '#fff', border: '1px solid #e5e7eb',
      borderRadius: '8px', boxShadow: '0 10px 25px rgba(0,0,0,0.15)',
      display: 'none', zIndex: '10001', overflow: 'hidden'
    });

    this.continueOption = document.createElement('button');
    this.continueOption.innerHTML = 'Continue Generation';
    this.continueOption.disabled = true;
    Object.assign(this.continueOption.style, {
      width: '100%', padding: '12px 16px', background: '#fff', color: '#9ca3af',
      border: 'none', textAlign: 'left', fontSize: '14px', cursor: 'not-allowed'
    });
    this.continueOption.addEventListener('click', () => {
      if (!this.continueOption.disabled) {
        this.closeDropdown();
        this.handleContinueClick();
      }
    });
    dropdownMenu.appendChild(this.continueOption);

    buttonContainer.appendChild(this.button);
    buttonContainer.appendChild(dropdownToggle);
    buttonContainer.appendChild(dropdownMenu);
    (document.querySelector('.tox-sidebar-wrap')?.parentElement ?? document.body).appendChild(buttonContainer);

    this.buttonContainer = buttonContainer;
    this.dropdownToggle = dropdownToggle;
    this.dropdownMenu = dropdownMenu;

    this.applyButtonPosition();
    this.enableButtonDragging();

    this.button.addEventListener('click', (e) => {
      if (this.didDragButton) { e.preventDefault(); return; }
      this.handleButtonClick();
    });
    dropdownToggle.addEventListener('click', (e) => {
      e.stopPropagation();
      this.toggleDropdown();
    });
    document.addEventListener('click', (e) => {
      if (!buttonContainer.contains(e.target)) this.closeDropdown();
    });

    this.createContinueButton();
  }

  toggleDropdown() {
    this.dropdownMenu.style.display = this.dropdownMenu.style.display === 'block' ? 'none' : 'block';
  }
  closeDropdown() { this.dropdownMenu.style.display = 'none'; }

  enableContinueOption() {
    this.continueOption.disabled = false;
    this.continueOption.style.color = '#1f2937';
    this.continueOption.style.cursor = 'pointer';
  }

  createContinueButton() {
    if (this.continueButton) return;
    this.continueButton = document.createElement('button');
    this.continueButton.innerHTML = 'Continue Generation';
    Object.assign(this.continueButton.style, {
      position: 'absolute', top: 'calc(100% + 8px)', left: '0', width: '100%',
      padding: '8px 14px', background: 'linear-gradient(135deg,#065f46,#059669)',
      color: '#fff', border: 'none', borderRadius: '8px', fontSize: '13px',
      fontWeight: '600', cursor: 'pointer', display: 'none', zIndex: '10002'
    });
    this.buttonContainer.appendChild(this.continueButton);
    this.continueButton.addEventListener('click', () => this.handleContinueClick());
  }

  showContinueButton() { if (this.continueButton) this.continueButton.style.display = 'block'; }
  hideContinueButton() { if (this.continueButton) this.continueButton.style.display = 'none'; }

  async handleButtonClick() {
    if (this.isProcessing) return;
    await this.refreshSession();
    if (!this.authToken) {
      alert('Please log in first via extension settings.');
      chrome.runtime.openOptionsPage();
      return;
    }

    const title = (document.querySelector('span.key-refTitle.editable')?.textContent || '').trim();
    const content = this.getTinyMCEContent({ format: 'text' }).trim();

    if (!title && !content) {
      alert('Please enter a title (e.g., "Design Inputs for Blood Pressure Monitor")');
      return;
    }

    this.setButtonState(true, 'Generating Design Inputs...');
    this.clearStreamingFallback();

    try {
      const generated = await this.generateDocument(title, content, (chunk, agg) => {
        this.renderStreamingContent(agg, true);
      });
      this.renderStreamingContent(generated, false);
      this.showNotification('Design Inputs generated successfully!');
      this.lastGeneratedContent = generated;
      this.enableContinueOption();
    } catch (err) {
      alert(err.message || 'Generation failed');
    } finally {
      this.setButtonState(false, 'Generate Design Inputs');
    }
  }

  async handleContinueClick() {
    if (this.isProcessing || !this.lastGeneratedContent) return;
    this.setButtonState(true, 'Continuing...');
    this.hideContinueButton();

    try {
      const continued = await this.continueGeneration(this.lastGeneratedContent, (chunk, agg) => {
        this.renderStreamingContent(agg, true);
      });
      this.renderStreamingContent(continued, false);
      this.lastGeneratedContent = continued;
      this.showNotification('Design Inputs continued successfully!');
      this.enableContinueOption();
    } catch (err) {
      alert(err.message || 'Continuation failed');
    } finally {
      this.setButtonState(false, 'Generate Design Inputs');
    }
  }

  // FINAL VERSION: Exact format you requested — with headings + bullet points
  async generateDocument(title, content, onChunk) {
    const prompt = `Generate a complete "Design Input" document in clean, professional HTML format for Matrix Requirements (MatrixReq).

Device: "${title}"
User Notes: ${content || "None"}

Return ONLY valid HTML (no markdown, no explanations).

Structure must be exactly like this:

<h2>Design Input</h2>

<h3>Functional and Performance Requirements</h3>
<ul>
  <li><strong>Material of Construction:</strong> The device shall be constructed from medical-grade [material] compliant with ISO 10993 and ASTM FXX...</li>
  <li><strong>Component Design and Dimension:</strong> All components shall conform to drawing tolerances of ±0.05 mm unless otherwise specified...</li>
  <!-- Continue with all sub-points, full "shall" statements, exact standards -->
</ul>

<h3>Biological and Safety Requirements</h3>
<ul>
  <li><strong>Raw Material Compatibility:</strong> All materials shall be biocompatible per ISO 10993-1:2018...</li>
  <!-- etc. -->
</ul>

Include ALL 8 sections exactly as listed below. Every bullet must be a full, traceable "shall" requirement with specific standards, clauses, and quantitative criteria where applicable.

Sections (in this exact order):

1. Functional and Performance Requirements
   - Material of Construction
   - Component Design and Dimension
   - Critical Design Features
   - Tolerances
   - Mechanical Properties and Tests (wear, tear, tensile, elongation — as applicable)
   - Device Type (implant / instrument / external device)
   - ASTM/ISO references required

2. Biological and Safety Requirements
   - Raw Material Compatibility
   - Inertness and Sterilization Tolerance
   - Chemical Compatibility
   - Biological Safety (cytotoxicity, irritation, sensitization, systemic effects)
   - Biocompatibility Tests (ISO 10993-1, USP <87>/<88>)
   - Contact Type (nature, location, duration)

3. Labeling and IFU Requirements
   - Label Information (name, code, lot, expiry, symbols)
   - Labeling Standards (EN ISO 15223-1, EN ISO 20417, 21 CFR 801.109, ISO 14630)
   - IFU / e-IFU Requirements (indication, warnings, usage, multilingual, EU Reg 207/2012)
   - Region- and Class-Specific Labeling

4. Sterilization Requirements
   - Sterilization Method (EO, Steam, Gamma — based on compatibility)
   - Validation Tests (bioburden, SAL 10⁻⁶, residuals, endotoxins)
   - Device-Specific Compatibility

5. Stability / Shelf Life Requirements
   - Shelf Life Objective and Target Duration
   - Stability Factors (temperature, humidity, UV, packaging)
   - Stability Study Type (real-time, accelerated, post-aging validation)

6. Packaging and Shipping Requirements
   - Packaging Objectives (protection from light, moisture, contamination, damage, sterility)
   - Packaging Materials (Tyvek, foil, blister)
   - Barrier Properties
   - Packaging Configuration (primary, secondary, tertiary; include IFU)

7. Manufacturing Requirements
   - Facility Infrastructure (GMP design, epoxy flooring, HEPA)
   - Cleanroom Classification (ISO Class 8 or better)
   - Equipment and Sanitation
   - QC and Storage (environmental control, microbiology lab, USP water)

8. Statutory and Regulatory Requirements
   - Indian Regulatory (CDSCO Class A–D, MD-13, MD-9)
   - EU Regulatory (CE Marking, EU MDR, GSPR, Technical File, ISO 13485)
   - US FDA (Class I/II/III, 510(k)/PMA, 21 CFR 820)

Rules:
- Use full "shall" statements
- Include exact standard names, years, and clause numbers
- Be specific to the device whenever possible
- Do NOT use tables — use <h2>, <h3>, <ul>, <li>, <strong> only
- Return clean, valid HTML only

Generate now.`;

    const response = await fetch(`${this.apiBaseUrl}/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${this.authToken}`
      },
      body: JSON.stringify({ message: prompt })
    });

    if (!response.ok) throw new Error('Failed to generate Design Inputs');
    const data = await response.json();
    let html = (data.reply || '').trim();

    html = html.replace(/```html/g, '').replace(/```/g, '').trim();

    let aggregated = '';
    const lines = html.split('\n');
    for (const line of lines) {
      aggregated += line + '\n';
      if (onChunk) onChunk(line + '\n', aggregated);
      await new Promise(r => setTimeout(r, 40));
    }

    return aggregated;
  }

  async continueGeneration(currentContent, onChunk) {
    const prompt = `Continue the Design Input document from where it left off.

Current content:
${currentContent}

Instructions:
- Detect the last completed section or bullet point
- Continue with the next logical section or sub-point
- Maintain exact same HTML structure: <h3>, <ul>, <li><strong>Text:</strong> requirement...</li>
- Add at least 3–5 new detailed bullet points
- Do not repeat anything already written
- Keep using full "shall" statements and exact regulatory references
- Return only clean HTML (no <h2> again, no closing tags needed)

Continue now:`;

    const response = await fetch(`${this.apiBaseUrl}/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${this.authToken}`
      },
      body: JSON.stringify({ message: prompt })
    });

    if (!response.ok) throw new Error('Failed to continue');
    const data = await response.json();
    let newHtml = (data.reply || '').trim();
    newHtml = newHtml.replace(/```html/g, '').replace(/```/g, '').trim();

    const fullContent = currentContent.trim() + '\n' + newHtml;

    let aggregated = currentContent;
    const lines = newHtml.split('\n');
    for (const line of lines) {
      if (line.trim()) {
        aggregated += line + '\n';
        if (onChunk) onChunk(line + '\n', aggregated);
        await new Promise(r => setTimeout(r, 50));
      }
    }

    return fullContent;
  }

  setButtonState(processing, text) {
    this.isProcessing = processing;
    this.button.disabled = processing;
    this.button.innerHTML = text;
    this.button.style.cursor = processing ? 'not-allowed' : 'grab';
  }

  renderStreamingContent(content, throttle = false) {
    if (throttle && Date.now() - this.lastRenderTime < this.renderThrottleMs) return;
    this.lastRenderTime = Date.now();

    const success = this.setTinyMCEContent(content);
    if (!success) {
      const preview = this.ensureStreamingFallback();
      preview.innerHTML = content;
    }
    return success;
  }

  ensureStreamingFallback() {
    if (this.streamingFallback) return this.streamingFallback;
    const div = document.createElement('div');
    div.style.cssText = 'position:fixed;bottom:20px;right:20px;max-width:600px;max-height:70vh;overflow:auto;background:rgba(15,23,42,0.95);color:#f0f9ff;padding:20px;border-radius:12px;z-index:10002;font-size:13px;line-height:1.5;border:1px solid #475569;';
    document.body.appendChild(div);
    this.streamingFallback = div;
    return div;
  }

  clearStreamingFallback() {
    this.streamingFallback?.remove();
    this.streamingFallback = null;
  }

  getTinyMCEContent({ format = 'text' } = {}) {
    const iframe = document.querySelector('#rt2_2_ifr');
    if (iframe?.contentDocument?.body) {
      return format === 'html'
        ? iframe.contentDocument.body.innerHTML
        : iframe.contentDocument.body.textContent || '';
    }
    if (window.tinymce?.get('rt2_2')) {
      return window.tinymce.get('rt2_2').getContent({ format });
    }
    return '';
  }

  setTinyMCEContent(html) {
    if (window.tinymce?.get('rt2_2')) {
      window.tinymce.get('rt2_2').setContent(html);
      return true;
    }
    const iframe = document.querySelector('#rt2_2_ifr');
    if (iframe?.contentDocument?.body) {
      iframe.contentDocument.body.innerHTML = html;
      return true;
    }
    return false;
  }

  showNotification(msg) {
    const n = document.createElement('div');
    n.textContent = msg;
    Object.assign(n.style, {
      position: 'fixed', bottom: '20px', right: '20px', background: '#0f766e',
      color: '#fff', padding: '14px 20px', borderRadius: '8px', zIndex: '10001',
      fontWeight: '600', boxShadow: '0 4px 12px rgba(0,0,0,0.3)'
    });
    document.body.appendChild(n);
    setTimeout(() => n.remove(), 3500);
  }

  readStorage(keys) {
    return new Promise(r => chrome.storage.sync.get(keys, r));
  }

  enableButtonDragging() {
    const state = { dragging: false, startX: 0, startY: 0, offsetX: 0, offsetY: 0 };
    const down = (e) => {
      if (e.target === this.dropdownToggle) return;
      state.dragging = true;
      state.startX = e.clientX;
      state.startY = e.clientY;
      const rect = this.buttonContainer.getBoundingClientRect();
      state.offsetX = e.clientX - rect.left;
      state.offsetY = e.clientY - rect.top;
      this.button.style.cursor = 'grabbing';
      e.preventDefault();
    };
    const move = (e) => {
      if (!state.dragging) return;
      const top = e.clientY - state.offsetY;
      const left = e.clientX - state.offsetX;
      this.buttonContainer.style.top = `${top}px`;
      this.buttonContainer.style.left = `${left}px`;
      this.buttonPosition = { top, left };
    };
    const up = () => {
      if (state.dragging) {
        state.dragging = false;
        this.button.style.cursor = 'grab';
        chrome.storage.sync.set({ assistant_button_position: this.buttonPosition });
      }
    };
    this.button.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  applyButtonPosition() {
    if (this.buttonContainer && this.buttonPosition) {
      this.buttonContainer.style.top = `${this.buttonPosition.top}px`;
      this.buttonContainer.style.left = `${this.buttonPosition.left}px`;
    }
  }

  isValidPosition(p) {
    return p && typeof p.top === 'number' && typeof p.left === 'number';
  }
}

try {
  new LocalMatrixAIAssistant();
} catch (e) {
  console.error('LocalMatrixAI init failed', e);
}