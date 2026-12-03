# CardBoard requierements

CardBoard shall be a collaborative web application that allows users to place cards and groups on a board. Users shall be able to drag and drop cards between different groups. The application shall also allow users to add new groups and cards.

## Architecture and Design guidelines

- use TypeScript for code.
- Persistence shall use JSON files.
- Use a lockfile to prevent multiple edits on the same file simultaneously.
- Use a model-view-controller (MVC) architecture.
- make sure persistence is separated from the application logic.
- Server shall run on port 8080 by default.

# Requirements

The application shall have the following features:

## User interface

- toolbar with buttons for adding groups, cards and selecting/deselecting/moving items on the top border
- toolbar buttons shall be order left to right.
- the toolbar shall not scroll with the canvas = shall always stay visible.
- when a toolbar button is selected, its background color shall be highlighted.
- for card or group when clicking into some empty area shall place the element at that position and go right into edit mode.
- indicator how many users are currently on the board is shown in the toolbar in the top right corner.
- the model of available cards an groups shall be shown on the left side.
- the toolbar shall allow to select the view type
- the user shall be able to drag and drop elements from the model panel onto a view.

## Collaborative mode

- At entering a board the first time, users shall be asked for a name and select a user color.
- The user name and color assignment shall be stored on the server.
- the user name shall be stored in browser local storage, this way it can be detected if a user already exists.
- The user name shall be displayed in the toolbar at the top right corner together with the user color.
- The list of user colors shall be as follows:
-- #005599
-- #558899
-- #009922
-- #BB7700
-- #CC2200
-- #992299
-- #662299

- when a user creates a card or group, it shall be assigned the username
- each card and group shall show a 8px top bar in the user color, looking up the color in the user directory
- the top bar of cards or groups shall be shown in the users color
- when a user changes an element on a board, their name or their color, the board and toolbar shall update in all other users sessions.
- the toolbar shall show the number of active (connected) users in the top right corner.
- hovering over the number of users shall show the list of all known users in a tooltip; users not currently connected are shown toned down.

## Multiple boards

- The Cardboard app shall support multiple boards
- each board shall have its own list of users
- each board shall be identified via a unique identifier using the same mechanism as for elements.
- Json persistence shall use the naming scheme `<board_id>_board.json` for boards.
- Json persistence shall use the naming scheme `<board_id>_users.json` for users.
- each board shall have its own name
- while using a board, the applicaton shall notify other sessions and transmit the board id.
- while using a board, the applicaton shall only listen to changes on that same board id.
- When no board id is stored in browser local storage, a board selection shall be shown to select a board.
- the currently used board id shall be stored in browser local storage.
- board and user login shall be presented together in the same UI.
- the user color selection shall be board specific.
- the board selection shall allow to enter a new board name. In this case a new board with new id will be created.
- the username which created a board, shall be stored in the board json file.
- show a short instruction text for the board selection and user login UI

## Card element

- default size is 200 pixels or approx 30 characters wide.
- Border shall be 2px thick continuous
- Text shall be centered horizontally
- Text shall be rendered with word break
- Height shall adapt according to number of lines needed
- clicking on the card border shall select the card.

## Group element

- Shall have default size of 2x2 cards plus padding around the cards of 20 pixels.
- minimum size is 1x1 card plus including padding.
- border shall be 1.33px dotted.
- Text label to centered on the top border line.
- moving a group shall move all cards within it.
- there are 2 types of group elements: Usecase and FunctionalGroup

## Select and moving elements

- Clicking on an empty space on the board shall deselect all selected items.
- The top 8px of the top border of an element are the visible dragging bar.
- The visible dragging bar, 6px below it inside the element, and 6px area inside of an element border shall trigger a selection of that element.
- Clicking on an elements while holding down the Ctrl key shall toggle that item into the selected items
- Dragging any selected item shall move all selected items to the position of the mouse cursor.
- Pressing the delete key shall delete all references of selected items. The elements remain in the model.
- When dragging an element that was not selected, clear other selected items as soon as actual movement occurs during drag. If the element was already selected, preserve existing selection.
- selection shall be local per session only. No persistence and notifications to other users sessions.
- a 15px grid shall be applied to the position of elements.
- a 15px grid shall be applied to the size of elements.

## Resizing elements

- The bottom right of an elements shall show a resize handle.
- Dragging the resize handle shall allow the user to resize the element vertically and horizontally.
- Hovering over the resize handle shall change the mouse curser to indicate that the element is being resized.
- Hovering over the resize handle shall change handler to indicate that the element is being resized.
- while resizing elements, the grid shall not be applied to the element size.
- when releasing the drag handle, the grid shall be applied to the element size.

## Text editor

- Clicking on any element containing text, shall start editing this text in place.

## View concept

- There shall be view types: Usecase and Functional.
- For each view the set of references of the elements in that view are stored.
- An element can be placed on multiple views.
- An element can be deleted in the model panel, after a confirmation from the user.
- In the Usecase view cards and usecase groups shall be shown in the model panel.
- In the Functional view cards and functional groups shall be shown in the model panel.

## FAS-as-a-Formula integration

- Cardboard shall support FAS-as-a-Formula integration to transform a functional view into a functional architecture according to SysMLv2
- The FAS integraton shall create a matrix of elements and their references.

## Import / Export

- The separator character is `TAB` if more than one column is used.

### CSV file import

- Add toolbar item for importing CSV card files.
- Add toolbar item for importing CSV group files.
- Import functions shall show a file selection dialog.
- For import files, each line represents a card or group.
- Each card or group which doesn't exist in the canvas shall be created (match by text)
- automatically created elements shall be placed below the last existing element, ordering left to right, 5 cards per row.

### CSV file export

- Add toolbar item for exporting CSV card files.
- Add toolbar item for exporting CSV group files.
- Add toolbar item for exporting CSV mapping files.
- Export functions shall show a file save dialog.
- For export files, each line represents a card or group.
- For mapping files, the 1st column shall be the group, the 2nd column shall be the card.

### SysMLv2 file export

- Add a toolbar item for exporting SysMLv2 a file named "board.sysml".
- The SysMLv2 export shall include all elements and their relationships of the Functional View.




## Design choices

- The local session shall update the UI on local changes, either directly or by re-fetching state from the server.
- The local session shall never rely on the broadcast message system via the server for local changes.
- The local session can use server service endpoints for persistence, getting ids, user directory etc.
- Quantization of coordinates and sizes are only allowed to be applied client side.
- Quantization of coordinates and sizes are only allowed to happen right after user interaction like create/add/move/resize.
- Quantization of coordinates and sizes are NOT allowed on client side as a reaction of broadcast messages from server.

## Observations

