import { Component, HostListener, inject, OnDestroy, OnInit, Renderer2 } from '@angular/core';
import { MonacoEditorConstructionOptions, MonacoStandaloneCodeEditor, MonacoEditorModule } from '@materia-ui/ngx-monaco-editor';
import { Database, ref, set, onValue, DatabaseReference, get, child, remove, onChildAdded, onChildChanged, onChildRemoved, Unsubscribe, update } from '@angular/fire/database';
import { ActivatedRoute } from '@angular/router';
import { Languages } from '../../enums/languages';
import { FormControl, FormGroup, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { Subject, takeUntil } from 'rxjs';
import { MatFormField, MatLabel } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { MatSelect } from '@angular/material/select';
import { MatOption } from '@angular/material/core';
import { MatTooltip } from '@angular/material/tooltip';
import { User } from 'src/app/models/user';
import { Themes } from 'src/app/enums/themes';
import { Colors } from 'src/app/enums/colors';

@Component({
  selector: 'app-editor',
  templateUrl: './editor.component.html',
  styleUrls: ['./editor.component.css'],
  standalone: true,
  imports: [
    FormsModule,
    ReactiveFormsModule,
    MatFormField,
    MatLabel,
    MatInput,
    MatSelect,
    MatOption,
    MatTooltip,
    MonacoEditorModule
  ]
})
export class EditorComponent implements OnInit, OnDestroy {

  private route = inject(ActivatedRoute);
  private database = inject(Database);
  private renderer = inject(Renderer2);

  languageEntries = Object.entries(Languages);
  themeEntries = Object.entries(Themes);
  private readonly colors = new Map<string, string>(Object.entries(Colors));

  private destroy$ = new Subject<void>();
  private defaultLanguage = this.languageEntries.find(f => f[1] == Languages.csharp)?.[0] ?? '';
  private defaultCode = '';
  private defaultTheme = this.themeEntries.find(f => f[1] == Themes.vs_dark)?.[0] ?? '';
  private readonly participantCode = crypto.randomUUID();
  private oldDecorations: string[] | undefined;
  private languageRef?: DatabaseReference;
  private codeRef?: DatabaseReference;
  private usersRef!: DatabaseReference;
  usersMap: Map<string, User> = new Map();
  private editor?: MonacoStandaloneCodeEditor;
  private applyingDatabaseCode = false;
  private key?: string;
  private currentUser?: User;
  private roomSubscriptions: Unsubscribe[] = [];

  shareStatus = '';

  async copyRoomLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      this.shareStatus = 'Invite link copied.';
    } catch {
      this.shareStatus = 'Copy the invite link from your address bar.';
    }
  }

  formGroup: FormGroup = new FormGroup({
    userName: new FormControl({ value: localStorage.getItem('userName') ?? '', disabled: true }),
    key: new FormControl({ value: '', disabled: true }),
    language: new FormControl(this.defaultLanguage),
    code: new FormControl(undefined)
  });

  editorOptions: MonacoEditorConstructionOptions = {
    language: this.defaultLanguage,
    automaticLayout: true,
    theme: localStorage.getItem('theme')?.replace('_', '-') ?? this.defaultTheme
  };

  async ngOnInit() {
    await this.removeOldData();

    const languageControl = this.formGroup.get('language');

    languageControl?.valueChanges
      .pipe(takeUntil(this.destroy$))
      .subscribe(async newValue => {
        this.editorOptions = { ...this.editorOptions, language: newValue ?? this.defaultLanguage };
        if (this.languageRef) {
          await set(this.languageRef, newValue);
        }
      });

    this.route.paramMap
      .pipe(takeUntil(this.destroy$))
      .subscribe(async params => {
        this.leaveRoom();
        this.key = params.get('key') ?? '';
        const currentUserCode = this.participantCode;
        const currentUserName = localStorage.getItem('userName') ?? '';
        const currentUserColor = localStorage.getItem('color') ?? '';
        this.currentUser = {
          code: currentUserCode,
          name: currentUserName,
          color: currentUserColor,
          position: { lineNumber: 1, column: 1 },
          selection: { begin: { lineNumber: 1, column: 1 }, end: { lineNumber: 1, column: 1 } }
        };
        this.usersMap.set(this.currentUser.code, this.currentUser);
        this.formGroup.get('key')?.patchValue(this.key);
        this.languageRef = ref(this.database, `${this.key}/language`);
        this.codeRef = ref(this.database, `${this.key}/code`);
        this.usersRef = ref(this.database, `${this.key}/users`);

        const usersRef = this.usersRef;
        this.roomSubscriptions.push(
          onValue(this.languageRef, snapshot => {
            if (languageControl && snapshot.val() !== languageControl.value) {
              languageControl.patchValue(snapshot.val() ?? this.defaultLanguage);
            }
          }),
          onValue(this.codeRef, snapshot => {
            this.applyDatabaseCode(snapshot.val() ?? this.defaultCode);
          }),
          onChildAdded(usersRef, snapshot => this.updateRemoteUser(snapshot.key, snapshot.val())),
          onChildChanged(usersRef, snapshot => this.updateRemoteUser(snapshot.key, snapshot.val())),
          onChildRemoved(usersRef, snapshot => {
            const code = snapshot.key;
            if (code && code !== this.participantCode) {
              this.usersMap.delete(code);
              this.removeStyles(code);
              this.updateUserOverlays();
            }
          })
        );

        await set(child(usersRef, currentUserCode), this.currentUser);
      });
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
    this.leaveRoom();
  }

  @HostListener('window:beforeunload') unloadNotification() {
    if (this.currentUser) {
      remove(child(this.usersRef, this.currentUser.code));
    }
  }

  editorInit(editor: MonacoStandaloneCodeEditor) {
    this.editor = editor;
    this.oldDecorations = undefined;
    this.updateUserOverlays();

    editor.onDidChangeCursorPosition(e => {
      if (this.currentUser && !this.applyingDatabaseCode) {
        this.currentUser.position.column = e.position.column;
        this.currentUser.position.lineNumber = e.position.lineNumber;
        set(child(this.usersRef, `${this.currentUser.code}/position`), this.currentUser.position);
      }
    });

    editor.onDidChangeCursorSelection(e => {
      if (this.currentUser && !this.applyingDatabaseCode) {
        this.currentUser.selection.begin.column = e.selection.startColumn;
        this.currentUser.selection.begin.lineNumber = e.selection.startLineNumber;
        this.currentUser.selection.end.column = e.selection.endColumn;
        this.currentUser.selection.end.lineNumber = e.selection.endLineNumber;
        set(child(this.usersRef, `${this.currentUser.code}/selection`), this.currentUser.selection);
      }
    });

    editor.onDidChangeModelContent(() => {
      if (this.codeRef && !this.applyingDatabaseCode) {
        set(this.codeRef, editor.getValue());
      }
      this.updateUserOverlays();
    });
  }

  private applyDatabaseCode(code: string): void {
    const codeControl = this.formGroup.get('code');
    if (!codeControl || codeControl.value === code) {
      return;
    }

    this.applyingDatabaseCode = true;
    try {
      codeControl.patchValue(code);
    } finally {
      this.applyingDatabaseCode = false;
    }
  }

  private leaveRoom() {
    this.roomSubscriptions.forEach(unsubscribe => unsubscribe());
    this.roomSubscriptions = [];
    this.unloadNotification();
    this.currentUser = undefined;
    this.usersMap.forEach(user => this.removeStyles(user.code));
    this.usersMap.clear();
    this.updateUserOverlays();
  }

  private updateRemoteUser(code: string | null, user: User) {
    if (!user || !code || code === this.participantCode || !/^[a-zA-Z0-9_-]+$/.test(code)) {
      return;
    }

    const previousUser = this.usersMap.get(code);
    if (!previousUser || previousUser.color !== user.color) {
      this.removeStyles(code);
      this.addStyles({ ...user, code });
    }
    this.usersMap.set(code, { ...user, code });
    this.updateUserOverlays();
  }

  private updateUserOverlays() {
    if (!this.editor?.getModel()) {
      return;
    }

    const decorations: monaco.editor.IModelDeltaDecoration[] = [];

    this.usersMap.forEach(user => {
      if (user.code === this.currentUser?.code) {
        return;
      }

      const position = user.position;

      if (position) {
        decorations.push({
          range: new monaco.Range(
            position.lineNumber,
            position.column,
            position.lineNumber,
            position.column),
          options: {
            beforeContentClassName: `cursor-${user.code}`,
            hoverMessage: { value: user.name ?? '' }
          }
        });
      }

      const selection = user.selection;

      if (selection?.begin?.lineNumber > 0 && selection?.end?.lineNumber > 0) {
        decorations.push({
          range: new monaco.Range(
            selection.begin.lineNumber,
            selection.begin.column,
            selection.end.lineNumber,
            selection.end.column
          ),
          options: {
            className: `highlight-${user.code}`
          }
        });
      }
    });

    this.oldDecorations = this.editor?.deltaDecorations(this.oldDecorations ?? [], decorations);
  }

  private removeStyles(userCode: string) {
    const styleElement = document.getElementById(`styles-${userCode}`);

    if (styleElement) {
      document.head.removeChild(styleElement);
    }
  }

  private addStyles(user: User) {
    const color = this.colors.get(user.color) ?? Colors.red;
    const styles = `.cursor-${user.code} { border-left: 2px solid ${color}; margin-right: -2px; } .highlight-${user.code} { background-color: ${color}; opacity: 0.35; }`;
    const styleSheet = this.renderer.createElement('style');
    styleSheet.id = `styles-${user.code}`;
    styleSheet.type = 'text/css';
    styleSheet.innerHTML = styles;
    this.renderer.appendChild(document.head, styleSheet);
  }

  private async removeOldData() {
    try {
      const dbRef = ref(this.database, '/'); 
      const now = Date.now(); 
      const cutoff = now - 24 * 60 * 60 * 1000; 
      const snapshot = await get(dbRef); 
      let updates: any = {}; 
  
      snapshot.forEach(x => { 
        if (parseInt(x.key) < cutoff) { 
          updates[x.key] = null; 
        } 
      }); 
      
      await update(dbRef, updates);
      console.log('Old data removed successfully!');
    } catch (error) {
      console.error();
    }
  }
}